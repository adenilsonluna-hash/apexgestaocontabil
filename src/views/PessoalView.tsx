import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Building2,
  CalendarClock,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  FileText,
  FileWarning,
  HeartPulse,
  LayoutDashboard,
  Lock,
  Send,
  ShieldCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import {
  AppState,
  HrAuditLogItem,
  HrEmployee,
  HrLeaveRecord,
  HrPayrollBatch,
  HrTerminationRecord,
  PessoalSubView,
  UserRole,
} from '../types/apex';
import { buildEsocialEventPayload } from '../utils/dpCalculations';
import {
  DpDocumentTemplateId,
  loadSavedDpDocumentTemplate,
  saveDpDocumentTemplate,
} from '../utils/dpDocumentTemplates';
import { monthLabel, todayIso, uid } from '../utils/format';
import { ClientDriveSyncHandler } from '../utils/googleDrive';
import { TAX_REGIME_SHORT_LABELS } from '../utils/regimeObligations';
import { PreviewTarget } from '../components/FilePreviewModal';
import { DpAdmissionsAndContractsTab } from '../components/pessoal/DpAdmissionsAndContractsTab';
import { DpAuditAndLegislationTab } from '../components/pessoal/DpAuditAndLegislationTab';
import { DpDashboardTab } from '../components/pessoal/DpDashboardTab';
import { DpDocumentsLibraryTab } from '../components/pessoal/DpDocumentsLibraryTab';
import { DpEmployeesTab } from '../components/pessoal/DpEmployeesTab';
import { DpEsocialAndChargesTab } from '../components/pessoal/DpEsocialAndChargesTab';
import { DpPayrollAndTimeTab } from '../components/pessoal/DpPayrollAndTimeTab';
import { DpRoutinesTab } from '../components/pessoal/DpRoutinesTab';
import { DpSstAndBenefitsTab } from '../components/pessoal/DpSstAndBenefitsTab';
import { UnifiedReportModal } from '../components/UnifiedReportModal';

interface PessoalViewProps {
  state: AppState;
  actorName: string;
  actorRole: UserRole;
  isMaster: boolean;
  canEdit: boolean;
  canDelete: boolean;
  defaultCompanyFilter?: string;
  initialSubTab?: PessoalSubView;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
  onPreviewFile: (target: PreviewTarget) => void;
  onOpenUsersGovernance?: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

type InternalDpTab =
  | 'painel'
  | 'funcionarios'
  | 'admissoes_contratos'
  | 'folha'
  | 'ferias_decimo'
  | 'ponto'
  | 'rescisoes_afastamentos'
  | 'sst_beneficios'
  | 'encargos'
  | 'esocial'
  | 'documentos'
  | 'auditoria';

const mapInitialTab = (sub?: PessoalSubView): InternalDpTab => {
  if (!sub || sub === 'painel') return 'painel';
  if (sub === 'funcionarios' || sub === 'pedidos') return 'funcionarios';
  if (sub === 'admissoes_contratos') return 'admissoes_contratos';
  if (sub === 'folha' || sub === 'folhas' || sub === 'calculadora') return 'folha';
  if (sub === 'ferias_decimo' || sub === 'rotinas') return 'ferias_decimo';
  if (sub === 'ponto') return 'ponto';
  if (sub === 'rescisoes_afastamentos') return 'rescisoes_afastamentos';
  if (sub === 'sst_beneficios') return 'sst_beneficios';
  if (sub === 'encargos') return 'encargos';
  if (sub === 'esocial') return 'esocial';
  if (sub === 'documentos') return 'documentos';
  if (sub === 'auditoria') return 'auditoria';
  return 'painel';
};

const DP_AREA_TABS: Array<{ id: InternalDpTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'painel', label: '1. Painel Geral', icon: LayoutDashboard },
  { id: 'funcionarios', label: '2. Funcionários', icon: Users },
  { id: 'admissoes_contratos', label: '3. Admissões e CCT', icon: ClipboardCheck },
  { id: 'folha', label: '4. Folha', icon: FileSpreadsheet },
  { id: 'ferias_decimo', label: '5. Férias e 13º', icon: CalendarClock },
  { id: 'ponto', label: '6. Ponto', icon: Clock },
  { id: 'rescisoes_afastamentos', label: '7. Rescisões e Afast.', icon: UserMinus },
  { id: 'sst_beneficios', label: '8. SST e Benefícios', icon: HeartPulse },
  { id: 'encargos', label: '9. Encargos e Cotas', icon: FileWarning },
  { id: 'esocial', label: '10. eSocial', icon: Send },
  { id: 'documentos', label: '11. Documentos', icon: FileText },
  { id: 'auditoria', label: '12. Auditoria e Regras', icon: ShieldCheck },
];

export function PessoalView({
  state,
  actorName,
  actorRole,
  isMaster,
  canEdit,
  canDelete,
  defaultCompanyFilter,
  initialSubTab,
  onUpdateState,
  onSyncFileToClientDrive,
  onPreviewFile,
  onOpenUsersGovernance,
  onNotify,
}: PessoalViewProps) {
  const today = todayIso();
  const [activeTab, setActiveTab] = useState<InternalDpTab>(() => mapInitialTab(initialSubTab));
  const [selectedClientId, setSelectedClientId] = useState<string>(defaultCompanyFilter || '');
  const [competencia, setCompetencia] = useState<string>(today.slice(0, 7));
  const [unifiedReportOpen, setUnifiedReportOpen] = useState(false);
  const [docTemplate, setDocTemplate] = useState<DpDocumentTemplateId>(() =>
    loadSavedDpDocumentTemplate(),
  );

  const handleSelectDocTemplate = useCallback((next: DpDocumentTemplateId) => {
    setDocTemplate(next);
    saveDpDocumentTemplate(next);
  }, []);

  useEffect(() => {
    if (initialSubTab) {
      setActiveTab(mapInitialTab(initialSubTab));
    }
  }, [initialSubTab]);

  useEffect(() => {
    if (defaultCompanyFilter !== undefined) {
      setSelectedClientId(defaultCompanyFilter || '');
    }
  }, [defaultCompanyFilter]);

  const selectedClient = useMemo(
    () => (selectedClientId ? state.c.find((c) => c.id === selectedClientId) : undefined),
    [state.c, selectedClientId],
  );

  const handleLogDpAudit = useCallback(
    (params: {
      clientId: string;
      operacao: string;
      moduloInterno: string;
      alvo?: string;
      detalhes?: string;
    }) => {
      const companyName =
        state.c.find((c) => c.id === params.clientId)?.nome || 'Escritório APEX (Consolidado)';
      const entry: HrAuditLogItem = {
        id: uid(),
        cli: params.clientId || 'escritorio',
        empresaNome: companyName,
        usuario: actorName,
        papel: actorRole,
        operacao: params.operacao,
        moduloInterno: params.moduloInterno,
        alvo: params.alvo,
        detalhes: params.detalhes,
        timestamp: Date.now(),
        dataIso: todayIso(),
      };
      onUpdateState((prev) => ({
        ...prev,
        hrAuditLogs: [entry, ...(prev.hrAuditLogs || [])].slice(0, 500),
      }));
    },
    [state.c, actorName, actorRole, onUpdateState],
  );

  const handleSimpleLogAudit = useCallback(
    (acao: string, modulo: string, detalhes: string, cliId?: string) => {
      handleLogDpAudit({
        clientId: cliId || selectedClientId,
        operacao: acao,
        moduloInterno: modulo,
        detalhes,
      });
    },
    [handleLogDpAudit, selectedClientId],
  );

  const handleSimpleNotify = useCallback(
    (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => {
      onNotify(msg, type === 'success' || type === 'info' || type === undefined);
    },
    [onNotify],
  );

  const handleQueueEsocialForEmployee = useCallback(
    (employee: HrEmployee, code: 'S-2200' | 'S-2205' | 'S-2206') => {
      const client = state.c.find((c) => c.id === employee.cli);
      if (!client) return;
      const ev = buildEsocialEventPayload({
        code,
        client,
        employee,
        competencia,
        ambiente: 'producao',
        procuracaoInfo: 'Procuração Eletrônica e-CAC APEX',
        createdBy: actorName,
        today: todayIso(),
      });
      onUpdateState((prev) => ({
        ...prev,
        hrEsocialEvents: [ev, ...(prev.hrEsocialEvents || [])],
      }));
    },
    [state.c, competencia, actorName, onUpdateState],
  );

  const handleQueueEsocialRoutine = useCallback(
    (params: {
      code: 'S-2230' | 'S-2299' | 'S-2399';
      employee: HrEmployee;
      leave?: HrLeaveRecord;
      termination?: HrTerminationRecord;
    }) => {
      const client = state.c.find((c) => c.id === params.employee.cli);
      if (!client) return;
      const ev = buildEsocialEventPayload({
        code: params.code,
        client,
        employee: params.employee,
        leave: params.leave,
        termination: params.termination,
        competencia,
        ambiente: 'producao',
        procuracaoInfo: 'Procuração Eletrônica e-CAC APEX',
        createdBy: actorName,
        today: todayIso(),
      });
      onUpdateState((prev) => ({
        ...prev,
        hrEsocialEvents: [ev, ...(prev.hrEsocialEvents || [])],
      }));
    },
    [state.c, competencia, actorName, onUpdateState],
  );

  const handleGenerateEsocialFromClosedBatch = useCallback(
    (batch: HrPayrollBatch) => {
      const client = state.c.find((c) => c.id === batch.cli);
      if (!client) return;
      const refToday = todayIso();
      const createdEvents = [
        ...batch.linhas.map((line) => {
          const emp = (state.hrEmployees || []).find((e) => e.id === line.employeeId);
          return buildEsocialEventPayload({
            code: 'S-1200',
            client,
            employee: emp,
            batch,
            competencia: batch.competencia,
            ambiente: 'producao',
            procuracaoInfo: 'Procuração Eletrônica e-CAC APEX',
            createdBy: actorName,
            today: refToday,
          });
        }),
        buildEsocialEventPayload({
          code: 'S-1299',
          client,
          batch,
          competencia: batch.competencia,
          ambiente: 'producao',
          procuracaoInfo: 'Procuração Eletrônica e-CAC APEX',
          createdBy: actorName,
          today: refToday,
        }),
      ];

      onUpdateState((prev) => ({
        ...prev,
        hrEsocialEvents: [...createdEvents, ...(prev.hrEsocialEvents || [])],
      }));
    },
    [state.c, state.hrEmployees, actorName, onUpdateState],
  );

  const handleReopenBatchEsocial = useCallback(
    (batch: HrPayrollBatch, motivo: string) => {
      const client = state.c.find((c) => c.id === batch.cli);
      if (!client) return;
      const ev = buildEsocialEventPayload({
        code: 'S-1298',
        client,
        batch,
        competencia: batch.competencia,
        ambiente: 'producao',
        procuracaoInfo: 'Procuração Eletrônica e-CAC APEX',
        createdBy: actorName,
        today: todayIso(),
      });
      onUpdateState((prev) => ({
        ...prev,
        hrEsocialEvents: [
          { ...ev, mensagemRetorno: `Reabertura solicitada: ${motivo}` },
          ...(prev.hrEsocialEvents || []),
        ],
      }));
    },
    [state.c, actorName, onUpdateState],
  );

  return (
    <div className="space-y-5" data-testid="pessoal-module-root">
      {/* Header & Multi-Company Context Bar */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
          <div className="space-y-1 flex-1 min-w-0 sm:min-w-[260px]">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-teal-700 dark:text-teal-400">
              <Briefcase className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Departamento Pessoal Multiempresas</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                ·
              </span>
              <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                Uso exclusivo interno · Escritório APEX
              </span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              {selectedClient
                ? selectedClient.nome
                : 'Central do Departamento Pessoal — Carteira APEX'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {selectedClient
                ? `Ambiente trabalhista isolado · ${selectedClient.doc || 'CNPJ não informado'} · ${TAX_REGIME_SHORT_LABELS[selectedClient.regime || 'simples_nacional']} · Competência ${monthLabel(competencia)}`
                : `Visão consolidada de ${state.c.length} empresa(s) cliente(s) · Selecione uma empresa ao lado para operar no ambiente isolado.`}
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2 sm:gap-2.5 w-full sm:w-auto">
            <div className="flex-1 sm:flex-none min-w-0">
              <label
                htmlFor="dp-company-selector"
                className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1"
              >
                Empresa Cliente (Isolamento DP)
              </label>
              <div className="relative flex items-center">
                <Building2
                  className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none"
                  aria-hidden="true"
                />
                <select
                  id="dp-company-selector"
                  data-testid="dp-company-selector"
                  value={selectedClientId}
                  onChange={(e) => setSelectedClientId(e.target.value)}
                  className="w-full sm:w-auto sm:min-w-[230px] max-w-full sm:max-w-xs pl-8 pr-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="">Todas as empresas (Visão Consolidada APEX)</option>
                  {state.c.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.codigo ? `${client.codigo} · ` : ''}
                      {client.nome}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="dp-competencia-input"
                className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1"
              >
                Competência
              </label>
              <input
                id="dp-competencia-input"
                data-testid="dp-competencia-input"
                type="month"
                value={competencia}
                onChange={(e) => setCompetencia(e.target.value || today.slice(0, 7))}
                className="px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="button"
              data-testid="dp-unified-report-btn"
              onClick={() => setUnifiedReportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 text-[#0369A1] dark:text-[#7DD3FC] hover:brightness-95 px-3 py-2 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Relatório PDF
            </button>
          </div>
        </div>

        {/* 12-Area Organized Navigation Grid */}
        <nav
          aria-label="Áreas do Departamento Pessoal"
          className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-1.5 pt-3 border-t border-slate-100 dark:border-slate-800"
        >
          {DP_AREA_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`dp-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg transition whitespace-nowrap overflow-hidden cursor-pointer ${
                  active
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </section>

      {/* Active Area Content */}
      {activeTab === 'painel' && (
        <DpDashboardTab
          state={state}
          selectedClientId={selectedClientId}
          competencia={competencia}
          actorName={actorName}
          canEdit={canEdit}
          onUpdateState={onUpdateState}
          onSelectCompany={(clientId, targetTab) => {
            setSelectedClientId(clientId);
            if (targetTab) setActiveTab(mapInitialTab(targetTab));
          }}
          onNavigateTab={(tab) => setActiveTab(mapInitialTab(tab))}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'funcionarios' && (
        <DpEmployeesTab
          state={state}
          selectedClientId={selectedClientId}
          actorName={actorName}
          actorRole={actorRole}
          canEdit={canEdit}
          canDelete={canDelete}
          onUpdateState={onUpdateState}
          onLogDpAudit={handleLogDpAudit}
          onQueueEsocialForEmployee={handleQueueEsocialForEmployee}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'admissoes_contratos' && (
        <DpAdmissionsAndContractsTab
          state={state}
          selectedClient={selectedClient}
          actorName={actorName}
          onUpdateState={onUpdateState}
          onLogAudit={handleSimpleLogAudit}
          onNotify={handleSimpleNotify}
          onNavigateTab={(tab) => setActiveTab(mapInitialTab(tab))}
        />
      )}

      {(activeTab === 'folha' || activeTab === 'ponto') && (
        <DpPayrollAndTimeTab
          state={state}
          selectedClientId={selectedClientId}
          competencia={competencia}
          actorName={actorName}
          canEdit={canEdit}
          mode={activeTab === 'ponto' ? 'ponto' : 'folha'}
          documentTemplate={docTemplate}
          onChangeDocumentTemplate={handleSelectDocTemplate}
          onUpdateState={onUpdateState}
          onLogDpAudit={handleLogDpAudit}
          onGenerateEsocialFromClosedBatch={handleGenerateEsocialFromClosedBatch}
          onReopenBatchEsocial={handleReopenBatchEsocial}
          onPreviewFile={onPreviewFile}
          onSyncFileToClientDrive={onSyncFileToClientDrive}
          onNotify={onNotify}
        />
      )}

      {(activeTab === 'ferias_decimo' || activeTab === 'rescisoes_afastamentos') && (
        <DpRoutinesTab
          state={state}
          selectedClientId={selectedClientId}
          competencia={competencia}
          actorName={actorName}
          canEdit={canEdit}
          mode={activeTab === 'rescisoes_afastamentos' ? 'rescisoes_afastamentos' : 'ferias_decimo'}
          documentTemplate={docTemplate}
          onChangeDocumentTemplate={handleSelectDocTemplate}
          onPreviewFile={onPreviewFile}
          onUpdateState={onUpdateState}
          onLogDpAudit={handleLogDpAudit}
          onQueueEsocialRoutine={handleQueueEsocialRoutine}
          onNavigateTab={(tab) => setActiveTab(mapInitialTab(tab))}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'sst_beneficios' && (
        <DpSstAndBenefitsTab
          state={state}
          selectedClient={selectedClient}
          actorName={actorName}
          isAuditorMaster={isMaster}
          onUpdateState={onUpdateState}
          onLogAudit={handleSimpleLogAudit}
          onNotify={handleSimpleNotify}
        />
      )}

      {(activeTab === 'encargos' || activeTab === 'esocial') && (
        <DpEsocialAndChargesTab
          state={state}
          selectedClientId={selectedClientId}
          competencia={competencia}
          actorName={actorName}
          actorRole={actorRole}
          canEdit={canEdit}
          mode={activeTab === 'encargos' ? 'encargos' : 'esocial'}
          onUpdateState={onUpdateState}
          onLogDpAudit={handleLogDpAudit}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'documentos' && (
        <DpDocumentsLibraryTab
          state={state}
          selectedClient={selectedClient}
          actorName={actorName}
          onUpdateState={onUpdateState}
          onLogAudit={handleSimpleLogAudit}
          onNotify={handleSimpleNotify}
        />
      )}

      {activeTab === 'auditoria' && (
        <DpAuditAndLegislationTab
          state={state}
          selectedClientId={selectedClientId}
          competencia={competencia}
          actorName={actorName}
          actorRole={actorRole}
          isMaster={isMaster}
          onNavigateTab={(tab) => setActiveTab(mapInitialTab(tab))}
          onOpenUsersGovernance={onOpenUsersGovernance}
        />
      )}
      <UnifiedReportModal
        open={unifiedReportOpen}
        state={state}
        reportKey={
          activeTab === 'encargos' || activeTab === 'esocial'
            ? 'dp_obrigacoes'
            : 'dp_quadro_folha'
        }
        context={selectedClientId ? 'escritorio_em_nome_cliente' : 'escritorio_interno'}
        targetClientId={selectedClientId}
        allowCompanySwitch
        actorName={actorName}
        onClose={() => setUnifiedReportOpen(false)}
        onPreviewFile={onPreviewFile}
        onUpdateState={onUpdateState}
        onNotify={onNotify}
      />
    </div>
  );
}
