import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Calculator,
  FileSpreadsheet,
  Paperclip,
  Plus,
  Search,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import {
  AppState,
  HrActor,
  HrAttachment,
  HrContractType,
  HrEmployee,
  HrEmployeeStatus,
  HrMonthlyPayroll,
  HrNoticeType,
  HrRequest,
  HrRequestStatus,
  HrRequestType,
  HrTerminationReason,
  PessoalSubView,
  StructuredAddress,
} from '../types/apex';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasStructuredAddressData,
  normalizeStructuredAddress,
  resolveAddressForEdit,
} from '../utils/address';
import { getClientName } from '../utils/finance';
import { brl, fileExtension, formatDate, formatFileSize, monthLabel, todayIso, uid } from '../utils/format';
import {
  createAdmissionRecord,
  createTerminationRequest,
  filterMonthlyPayrolls,
  getHrDashboardStats,
  HR_ATTACHMENT_CATEGORIES,
  HR_CONTRACT_LABELS,
  HR_EMPLOYEE_STATUS_LABELS,
  HR_NOTICE_LABELS,
  HR_PAYROLL_TYPES,
  HR_REQUEST_STATUS_LABELS,
  HR_TERMINATION_REASON_LABELS,
  transitionHrRequest,
} from '../utils/hr';
import { ClientDriveSyncHandler } from '../utils/googleDrive';
import { deleteStoredBlob, storeUploadedBlob } from '../utils/storage';
import { downloadDocumentWithRecovery } from '../utils/documentRecovery';
import { PreviewTarget } from './FilePreviewModal';
import { AddressFields } from './AddressFields';
import { HrAttachmentPicker, HrDraftAttachment } from './HrAttachmentPicker';
import { HrGroupedDocuments } from './HrGroupedDocuments';
import { TypedDocumentInput, TypedPhoneInput } from './MaskedInputs';
import { ConfirmDeleteModal, Modal } from './Modal';
import { PayrollCalculatorTab } from './PayrollCalculatorTab';
import { KpiCard, StatusLabel } from './StatusBadge';
import { VoiceFormButton } from './VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../types/voiceForm';
import { buildClientEntityRecords } from '../utils/voiceFormEngine';
import { detectPhoneKind, formatBrPhone, formatCpfOrCnpj } from '../utils/brDocuments';

interface HrWorkspaceProps {
  state: AppState;
  actor: HrActor;
  actorName?: string;
  scopeClientId?: string;
  defaultCompanyFilter?: string;
  initialSubTab?: PessoalSubView;
  canDelete?: boolean;
  readOnly?: boolean;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

type HrSubTab = PessoalSubView;

const REQUEST_STATUS_TONE: Record<HrRequestStatus, 'warning' | 'neutral' | 'success' | 'danger'> = {
  pendente: 'warning',
  em_analise: 'neutral',
  concluido: 'success',
  cancelado: 'danger',
};

const EMPLOYEE_STATUS_TONE: Record<HrEmployeeStatus, 'warning' | 'success' | 'danger' | 'neutral'> = {
  em_admissao: 'warning',
  ativo: 'success',
  ferias: 'neutral',
  afastado: 'warning',
  em_rescisao: 'danger',
  desligado: 'neutral',
};

export function HrWorkspace({
  state,
  actor,
  actorName,
  scopeClientId,
  defaultCompanyFilter,
  initialSubTab,
  canDelete = false,
  readOnly = false,
  onSyncFileToClientDrive,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: HrWorkspaceProps) {
  const today = todayIso();
  const isGlobalOffice = !scopeClientId && actor === 'escritorio';

  const [subTab, setSubTab] = useState<HrSubTab>(initialSubTab || 'pedidos');

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  const [calcEmployeeId, setCalcEmployeeId] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [filterCompany, setFilterCompany] = useState(scopeClientId || defaultCompanyFilter || '');

  useEffect(() => {
    if (!scopeClientId) {
      setFilterCompany(defaultCompanyFilter || '');
    }
  }, [defaultCompanyFilter, scopeClientId]);
  const [filterReqType, setFilterReqType] = useState<'' | HrRequestType>('');
  const [filterReqStatus, setFilterReqStatus] = useState<'' | HrRequestStatus>('');
  const [filterEmpStatus, setFilterEmpStatus] = useState<'' | HrEmployeeStatus>('');
  const [filterPayrollComp, setFilterPayrollComp] = useState('');

  // Monthly Payroll Modal state
  const [payrollModalOpen, setPayrollModalOpen] = useState(false);
  const [payCli, setPayCli] = useState(scopeClientId || state.c[0]?.id || '');
  const [payComp, setPayComp] = useState(today.slice(0, 7));
  const [payTitulo, setPayTitulo] = useState(HR_PAYROLL_TYPES[0]);
  const [payValorTotal, setPayValorTotal] = useState('');
  const [payColabs, setPayColabs] = useState('');
  const [payObs, setPayObs] = useState('');
  const [payVis, setPayVis] = useState(true);
  const [payFiles, setPayFiles] = useState<File[]>([]);
  const payFileRef = useRef<HTMLInputElement>(null);

  // Admission Modal
  const [admOpen, setAdmOpen] = useState(false);
  const [admCli, setAdmCli] = useState(scopeClientId || state.c[0]?.id || '');
  const [admNome, setAdmNome] = useState('');
  const [admCpf, setAdmCpf] = useState('');
  const [admRg, setAdmRg] = useState('');
  const [admPis, setAdmPis] = useState('');
  const [admCtps, setAdmCtps] = useState('');
  const [admNasc, setAdmNasc] = useState('');
  const [admTel, setAdmTel] = useState('');
  const [admPhoneKind, setAdmPhoneKind] = useState<'celular' | 'fixo'>('celular');
  const [admEmail, setAdmEmail] = useState('');
  const [admAddress, setAdmAddress] = useState<StructuredAddress>(createEmptyAddress);
  const [admCargo, setAdmCargo] = useState('');
  const [admDepto, setAdmDepto] = useState('');
  const [admTipo, setAdmTipo] = useState<HrContractType>('clt');
  const [admData, setAdmData] = useState(today);
  const [admSalario, setAdmSalario] = useState('');
  const [admJornada, setAdmJornada] = useState('44h semanais — Seg a Sex 08h às 18h');
  const [admBanco, setAdmBanco] = useState('');
  const [admDep, setAdmDep] = useState('0');
  const [admVt, setAdmVt] = useState(false);
  const [admVa, setAdmVa] = useState(false);
  const [admObs, setAdmObs] = useState('');
  const [admActivateNow, setAdmActivateNow] = useState(false);
  const [admCat, setAdmCat] = useState(HR_ATTACHMENT_CATEGORIES[0]);
  const [admDocRef, setAdmDocRef] = useState('');
  const [admDraftFiles, setAdmDraftFiles] = useState<HrDraftAttachment[]>([]);

  const admissionVoiceContext = useMemo<VoiceFormContext>(
    () => ({
      moduleId: 'rh_admissao',
      moduleTitle: 'Departamento Pessoal — Admissão',
      operationLabel: 'Nova admissão de funcionário',
      purpose: 'Preencher a ficha de admissão de colaborador com empresa, nome, CPF, cargo, tipo de contrato, salário, benefícios e data de início.',
      todayIso: today,
      fields: [
        ...(!scopeClientId
          ? [
              {
                key: 'clientId',
                label: 'Empresa empregadora',
                type: 'entity_ref' as const,
                entityGroup: 'clients',
                required: true,
              },
            ]
          : []),
        { key: 'nome', label: 'Nome completo do colaborador', type: 'text', required: true },
        { key: 'cpf', label: 'CPF', type: 'cpf_cnpj', required: true },
        { key: 'rg', label: 'RG', type: 'text' },
        { key: 'pis', label: 'PIS / NIS', type: 'text' },
        { key: 'nasc', label: 'Data de nascimento', type: 'date' },
        { key: 'tel', label: 'Telefone / WhatsApp', type: 'phone' },
        { key: 'email', label: 'E-mail', type: 'email' },
        { key: 'cargo', label: 'Cargo / Função', type: 'text', required: true },
        { key: 'depto', label: 'Departamento / Setor', type: 'text' },
        {
          key: 'tipo',
          label: 'Tipo de contrato',
          type: 'select',
          options: Object.entries(HR_CONTRACT_LABELS).map(([value, label]) => ({
            value,
            label,
          })),
        },
        { key: 'dataAdmissao', label: 'Data de admissão', type: 'date', required: true },
        { key: 'salario', label: 'Salário bruto mensal (R$)', type: 'currency', required: true },
        { key: 'jornada', label: 'Jornada de trabalho', type: 'text' },
        { key: 'dependentes', label: 'Quantidade de dependentes', type: 'number' },
        { key: 'vt', label: 'Vale-transporte?', type: 'boolean' },
        { key: 'va', label: 'Vale-alimentação / refeição?', type: 'boolean' },
        { key: 'obs', label: 'Observações', type: 'textarea' },
      ],
      currentValues: {
        clientId: admCli,
        nome: admNome,
        cpf: admCpf,
        rg: admRg,
        pis: admPis,
        nasc: admNasc,
        tel: admTel,
        email: admEmail,
        cargo: admCargo,
        depto: admDepto,
        tipo: admTipo,
        dataAdmissao: admData,
        salario: admSalario,
        jornada: admJornada,
        dependentes: admDep,
        vt: admVt,
        va: admVa,
        obs: admObs,
      },
      entities: scopeClientId
        ? undefined
        : {
            clients: buildClientEntityRecords(state.c),
          },
    }),
    [
      today,
      scopeClientId,
      admCli,
      admNome,
      admCpf,
      admRg,
      admPis,
      admNasc,
      admTel,
      admEmail,
      admCargo,
      admDepto,
      admTipo,
      admData,
      admSalario,
      admJornada,
      admDep,
      admVt,
      admVa,
      admObs,
      state.c,
    ],
  );

  const handleApplyAdmissionVoice = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);
    if (!scopeClientId && applied.has('clientId') && v.clientId) setAdmCli(String(v.clientId));
    if (applied.has('nome')) setAdmNome(String(v.nome || ''));
    if (applied.has('cpf')) {
      const doc = String(v.cpf || '');
      setAdmCpf(doc ? formatCpfOrCnpj(doc) : '');
    }
    if (applied.has('rg')) setAdmRg(String(v.rg || ''));
    if (applied.has('pis')) setAdmPis(String(v.pis || ''));
    if (applied.has('nasc') && v.nasc) setAdmNasc(String(v.nasc));
    if (applied.has('tel')) {
      const tel = String(v.tel || '');
      if (tel) {
        const pk = detectPhoneKind(tel);
        setAdmPhoneKind(pk);
        setAdmTel(formatBrPhone(tel, pk));
      } else {
        setAdmTel('');
      }
    }
    if (applied.has('email')) setAdmEmail(String(v.email || ''));
    if (applied.has('cargo')) setAdmCargo(String(v.cargo || ''));
    if (applied.has('depto')) setAdmDepto(String(v.depto || ''));
    if (applied.has('tipo') && typeof v.tipo === 'string' && v.tipo in HR_CONTRACT_LABELS) {
      setAdmTipo(v.tipo as HrContractType);
    }
    if (applied.has('dataAdmissao') && v.dataAdmissao) setAdmData(String(v.dataAdmissao));
    if (applied.has('salario')) setAdmSalario(String(v.salario ?? ''));
    if (applied.has('jornada')) setAdmJornada(String(v.jornada || ''));
    if (applied.has('dependentes')) {
      const n = Number(v.dependentes);
      if (Number.isFinite(n) && n >= 0) setAdmDep(String(Math.round(n)));
    }
    if (applied.has('vt') && typeof v.vt === 'boolean') setAdmVt(v.vt);
    if (applied.has('va') && typeof v.va === 'boolean') setAdmVa(v.va);
    if (applied.has('obs')) setAdmObs(String(v.obs || ''));
  };

  // Termination Modal
  const [termOpen, setTermOpen] = useState(false);
  const [termCli, setTermCli] = useState(scopeClientId || state.c[0]?.id || '');
  const [termEmpId, setTermEmpId] = useState('');
  const [termManualName, setTermManualName] = useState('');
  const [termManualCpf, setTermManualCpf] = useState('');
  const [termManualCargo, setTermManualCargo] = useState('');
  const [termDate, setTermDate] = useState(today);
  const [termReason, setTermReason] = useState<HrTerminationReason>('sem_justa_causa');
  const [termNotice, setTermNotice] = useState<HrNoticeType>('indenizado');
  const [termObs, setTermObs] = useState('');
  const [termCat, setTermCat] = useState('Carta de Demissão / Aviso');
  const [termDocRef, setTermDocRef] = useState('');
  const [termDraftFiles, setTermDraftFiles] = useState<HrDraftAttachment[]>([]);

  // Request Detail / Office Processing Modal
  const [detailReqId, setDetailReqId] = useState<string | null>(null);
  const [procStatus, setProcStatus] = useState<HrRequestStatus>('pendente');
  const [procFeedback, setProcFeedback] = useState('');
  const [procCat, setProcCat] = useState('Guias / eSocial');
  const [procDocRef, setProcDocRef] = useState('');
  const [procDraftFiles, setProcDraftFiles] = useState<HrDraftAttachment[]>([]);

  // Employee Detail / Edit Modal
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [empEditMode, setEmpEditMode] = useState(false);
  const [empCargo, setEmpCargo] = useState('');
  const [empDepto, setEmpDepto] = useState('');
  const [empSalario, setEmpSalario] = useState('');
  const [empTel, setEmpTel] = useState('');
  const [empPhoneKind, setEmpPhoneKind] = useState<'celular' | 'fixo'>('celular');
  const [empEmail, setEmpEmail] = useState('');
  const [empAddress, setEmpAddress] = useState<StructuredAddress>(createEmptyAddress);
  const [empObs, setEmpObs] = useState('');
  const [empDocCat, setEmpDocCat] = useState(HR_ATTACHMENT_CATEGORIES[0]);
  const [empDocRef, setEmpDocRef] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ label: string; onConfirm: () => void } | null>(null);

  const activeClientId = scopeClientId || filterCompany;
  const employees = state.hrEmployees || [];
  const requests = state.hrRequests || [];
  const payrolls = state.hrPayrolls || [];

  const stats = useMemo(
    () =>
      getHrDashboardStats(
        employees,
        requests,
        activeClientId || undefined,
        payrolls,
        actor === 'empresa',
      ),
    [employees, requests, payrolls, activeClientId, actor],
  );

  const filteredPayrolls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return filterMonthlyPayrolls(payrolls, {
      clientId: scopeClientId || filterCompany || undefined,
      competencia: filterPayrollComp || undefined,
      portalOnly: actor === 'empresa',
    }).filter((p) => {
      if (!q) return true;
      const comp = getClientName(state.c, p.cli).toLowerCase();
      return (
        p.titulo.toLowerCase().includes(q) ||
        p.nome.toLowerCase().includes(q) ||
        p.competencia.toLowerCase().includes(q) ||
        (p.observacoes || '').toLowerCase().includes(q) ||
        comp.includes(q)
      );
    });
  }, [payrolls, scopeClientId, filterCompany, filterPayrollComp, actor, search, state.c]);

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests
      .filter((r) => {
        if (scopeClientId && r.cli !== scopeClientId) return false;
        if (!scopeClientId && filterCompany && r.cli !== filterCompany) return false;
        if (filterReqType && r.tipo !== filterReqType) return false;
        if (filterReqStatus && r.status !== filterReqStatus) return false;
        if (q) {
          const comp = getClientName(state.c, r.cli).toLowerCase();
          const hit =
            r.funcionarioNome.toLowerCase().includes(q) ||
            (r.funcionarioCpf || '').toLowerCase().includes(q) ||
            (r.cargo || '').toLowerCase().includes(q) ||
            comp.includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
  }, [requests, scopeClientId, filterCompany, filterReqType, filterReqStatus, search, state.c]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .filter((e) => {
        if (scopeClientId && e.cli !== scopeClientId) return false;
        if (!scopeClientId && filterCompany && e.cli !== filterCompany) return false;
        if (filterEmpStatus && e.status !== filterEmpStatus) return false;
        if (q) {
          const comp = getClientName(state.c, e.cli).toLowerCase();
          const hit =
            e.nome.toLowerCase().includes(q) ||
            e.cpf.toLowerCase().includes(q) ||
            e.cargo.toLowerCase().includes(q) ||
            comp.includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }, [employees, scopeClientId, filterCompany, filterEmpStatus, search, state.c]);

  const detailReq: HrRequest | undefined = detailReqId
    ? requests.find((r) => r.id === detailReqId)
    : undefined;
  const selectedEmp: HrEmployee | undefined = selectedEmpId
    ? employees.find((e) => e.id === selectedEmpId)
    : undefined;

  const uploadDrafts = async (
    drafts: HrDraftAttachment[],
    owner: HrActor,
  ): Promise<{ attachments: HrAttachment[]; filesById: Array<{ attId: string; file: File; categoria: string }> }> => {
    const attachments: HrAttachment[] = [];
    const filesById: Array<{ attId: string; file: File; categoria: string }> = [];
    for (const item of drafts) {
      const aid = uid();
      const attId = uid();
      const stored = await storeUploadedBlob(aid, item.file);
      attachments.push({
        id: attId,
        nome: item.file.name,
        categoria: item.categoria,
        ...(item.referencia ? { referencia: item.referencia } : {}),
        aid,
        url: stored.url,
        tam: stored.sizeBytes,
        enviadoPor: owner,
        data: today,
      });
      filesById.push({ attId, file: item.file, categoria: item.categoria });
    }
    return { attachments, filesById };
  };

  const syncAttachmentsToDrive = (
    clientId: string,
    items: Array<{ attId: string; file: File; categoria: string }>,
    descriptionPrefix: string,
  ) => {
    if (!onSyncFileToClientDrive || !clientId || items.length === 0 || !onUpdateState) return;
    for (const { attId, file, categoria } of items) {
      void onSyncFileToClientDrive({
        clientId,
        filename: file.name,
        blob: file,
        description: `${descriptionPrefix} (${categoria})`,
        onSynced: (driveFile) => {
          onUpdateState((prev) => ({
            ...prev,
            hrEmployees: (prev.hrEmployees || []).map((emp) => ({
              ...emp,
              documentos: emp.documentos.map((doc) =>
                doc.id === attId
                  ? { ...doc, driveFileId: driveFile.id, driveWebViewLink: driveFile.webViewLink }
                  : doc,
              ),
            })),
            hrRequests: (prev.hrRequests || []).map((req) => ({
              ...req,
              anexos: req.anexos.map((att) =>
                att.id === attId
                  ? { ...att, driveFileId: driveFile.id, driveWebViewLink: driveFile.webViewLink }
                  : att,
              ),
            })),
          }));
        },
      });
    }
  };

  const handleDownloadAttachment = async (
    att: Pick<HrAttachment, 'aid' | 'url' | 'nome'> & { id?: string; driveWebViewLink?: string },
  ) => {
    try {
      const result = await downloadDocumentWithRecovery(state, {
        name: att.nome,
        url: att.url,
        aid: att.aid,
        docId: att.id,
        driveWebViewLink: att.driveWebViewLink,
      });
      if (result.recovered) {
        onNotify(`Arquivo "${result.effectiveName}" restaurado e baixado com sucesso.`, true);
      }
    } catch {
      onNotify('Não foi possível baixar o arquivo.');
    }
  };

  const openPayrollModal = () => {
    setPayCli(scopeClientId || activeClientId || state.c[0]?.id || '');
    setPayComp(filterPayrollComp || today.slice(0, 7));
    setPayTitulo(HR_PAYROLL_TYPES[0]);
    setPayValorTotal('');
    setPayColabs(stats.activeCount > 0 ? String(stats.activeCount) : '');
    setPayObs('');
    setPayVis(true);
    setPayFiles([]);
    setPayrollModalOpen(true);
  };

  const handleSubmitPayroll = async (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState || readOnly) return;
    if (!payCli || !payComp || !payTitulo.trim()) {
      onNotify('Informe a empresa, competência (mês/ano) e identificação da folha.');
      return;
    }
    if (payFiles.length === 0) {
      onNotify('Anexe pelo menos um arquivo de folha de pagamento.');
      return;
    }

    setSubmitting(true);
    try {
      const valorParsed = payValorTotal.trim() ? Number(payValorTotal) : undefined;
      const colabParsed = payColabs.trim() ? Number(payColabs) : undefined;
      const newItems: HrMonthlyPayroll[] = [];
      const syncedPairs: Array<{ payrollId: string; file: File }> = [];

      for (const file of payFiles) {
        const aid = uid();
        const payrollId = uid();
        const stored = await storeUploadedBlob(aid, file);
        newItems.push({
          id: payrollId,
          cli: payCli,
          competencia: payComp,
          titulo: payTitulo.trim(),
          valorTotal: Number.isFinite(valorParsed) ? valorParsed : undefined,
          colaboradoresCount: Number.isFinite(colabParsed) ? colabParsed : undefined,
          observacoes: payObs.trim() || undefined,
          nome: file.name,
          aid,
          url: stored.url,
          tam: stored.sizeBytes,
          enviadoPor: actor,
          data: today,
          vis: payVis,
        });
        syncedPairs.push({ payrollId, file });
      }

      onUpdateState(
        (prev) => ({
          ...prev,
          hrPayrolls: [...(prev.hrPayrolls || []), ...newItems],
        }),
        `Anexou ${newItems.length} folha(s) de pagamento mensal (${payComp} — ${getClientName(state.c, payCli)})`,
      );

      if (onSyncFileToClientDrive) {
        for (const pair of syncedPairs) {
          void onSyncFileToClientDrive({
            clientId: payCli,
            filename: pair.file.name,
            blob: pair.file,
            description: `Folha de pagamento Pessoal — ${payTitulo.trim()} (${payComp})`,
            onSynced: (driveFile) => {
              onUpdateState((prev) => ({
                ...prev,
                hrPayrolls: (prev.hrPayrolls || []).map((p) =>
                  p.id === pair.payrollId
                    ? { ...p, driveFileId: driveFile.id, driveWebViewLink: driveFile.webViewLink }
                    : p,
                ),
              }));
            },
          });
        }
      }

      setPayrollModalOpen(false);
      setSubTab('folhas');
      onNotify(`${newItems.length} folha(s) de pagamento anexada(s) com sucesso.`, true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePayroll = (item: HrMonthlyPayroll) => {
    if (!onUpdateState || !canDelete || readOnly) return;
    setDeleteTarget({
      label: `Excluir a folha "${item.titulo}" (${item.nome} · ${monthLabel(item.competencia)})?`,
      onConfirm: async () => {
        await deleteStoredBlob(item.aid);
        onUpdateState(
          (prev) => ({
            ...prev,
            hrPayrolls: (prev.hrPayrolls || []).filter((p) => p.id !== item.id),
          }),
          `Excluiu folha de pagamento mensal ${item.nome} (${item.competencia})`,
        );
        setDeleteTarget(null);
        onNotify('Folha de pagamento excluída.', true);
      },
    });
  };

  const openAdmissionModal = () => {
    setAdmCli(scopeClientId || activeClientId || state.c[0]?.id || '');
    setAdmNome('');
    setAdmCpf('');
    setAdmRg('');
    setAdmPis('');
    setAdmCtps('');
    setAdmNasc('');
    setAdmTel('');
    setAdmEmail('');
    setAdmAddress(createEmptyAddress());
    setAdmCargo('');
    setAdmDepto('');
    setAdmTipo('clt');
    setAdmData(today);
    setAdmSalario('');
    setAdmJornada('44h semanais — Seg a Sex 08h às 18h');
    setAdmBanco('');
    setAdmDep('0');
    setAdmVt(false);
    setAdmVa(false);
    setAdmObs('');
    setAdmActivateNow(false);
    setAdmCat(HR_ATTACHMENT_CATEGORIES[0]);
    setAdmDocRef('');
    setAdmDraftFiles([]);
    setAdmOpen(true);
  };

  const openTerminationModal = (preselectedEmp?: HrEmployee) => {
    const targetCli = preselectedEmp?.cli || scopeClientId || activeClientId || state.c[0]?.id || '';
    const companyEmps = employees.filter((e) => e.cli === targetCli && e.status === 'ativo');
    const chosenId = preselectedEmp?.id || companyEmps[0]?.id || '__manual__';
    setTermCli(targetCli);
    setTermEmpId(chosenId);
    setTermManualName('');
    setTermManualCpf('');
    setTermManualCargo('');
    setTermDate(today);
    setTermReason('sem_justa_causa');
    setTermNotice('indenizado');
    setTermObs('');
    setTermCat('Carta de Demissão / Aviso');
    setTermDocRef('');
    setTermDraftFiles([]);
    setTermOpen(true);
  };

  const openRequestDetail = (req: HrRequest) => {
    setDetailReqId(req.id);
    setProcStatus(req.status);
    setProcFeedback(req.retornoEscritorio || '');
    setProcCat('Guias / eSocial');
    setProcDocRef('');
    setProcDraftFiles([]);
  };

  const openEmployeeDetail = (emp: HrEmployee) => {
    setSelectedEmpId(emp.id);
    setEmpEditMode(false);
    setEmpCargo(emp.cargo);
    setEmpDepto(emp.departamento || '');
    setEmpSalario(String(emp.salario));
    setEmpTel(emp.telefone || '');
    setEmpEmail(emp.email || '');
    setEmpAddress(resolveAddressForEdit(emp.enderecoDetalhado, emp.endereco));
    setEmpObs(emp.observacoes || '');
    setEmpDocCat(HR_ATTACHMENT_CATEGORIES[0]);
    setEmpDocRef('');
  };

  const addDraftFiles = (
    files: FileList | null,
    categoria: string,
    setter: React.Dispatch<React.SetStateAction<HrDraftAttachment[]>>,
    referencia?: string,
  ) => {
    if (!files?.length) return;
    const items: HrDraftAttachment[] = [];
    for (let i = 0; i < files.length; i++) {
      items.push({ id: uid(), file: files[i], categoria, referencia });
    }
    setter((prev) => [...prev, ...items]);
  };

  const handleSubmitAdmission = async (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState || readOnly) return;
    if (!admCli || !admNome.trim() || !admCpf.trim() || !admCargo.trim() || !admData) {
      onNotify('Preencha empresa, nome completo, CPF, cargo e data prevista de admissão.');
      return;
    }
    const salaryNum = Number(admSalario);
    if (!Number.isFinite(salaryNum) || salaryNum <= 0) {
      onNotify('Informe um salário válido.');
      return;
    }

    setSubmitting(true);
    try {
      const { attachments: uploadedDocs, filesById } = await uploadDrafts(admDraftFiles, actor);
      const normAdmAddr = normalizeStructuredAddress(admAddress);
      const hasAdmAddr = hasStructuredAddressData(normAdmAddr);
      const { employee, request } = createAdmissionRecord({
        cli: admCli,
        nome: admNome,
        cpf: admCpf,
        rg: admRg,
        pis: admPis,
        ctps: admCtps,
        dataNascimento: admNasc,
        email: admEmail,
        telefone: admTel,
        endereco: hasAdmAddr ? formatStructuredAddress(normAdmAddr) : undefined,
        enderecoDetalhado: hasAdmAddr ? normAdmAddr : undefined,
        cargo: admCargo,
        departamento: admDepto,
        tipoContrato: admTipo,
        dataAdmissao: admData,
        salario: salaryNum,
        jornada: admJornada,
        bancoDados: admBanco,
        dependentes: Number(admDep) || 0,
        valeTransporte: admVt,
        valeAlimentacao: admVa,
        observacoes: admObs,
        documentos: uploadedDocs,
        ator: actor,
        solicitanteNome: actorName || getClientName(state.c, admCli),
        ativarImediatamente: admActivateNow,
        today,
      });

      onUpdateState(
        (prev) => ({
          ...prev,
          hrEmployees: [...(prev.hrEmployees || []), employee],
          hrRequests: [...(prev.hrRequests || []), request],
        }),
        `Registrou admissão de ${employee.nome} (${getClientName(state.c, admCli)})`,
      );
      syncAttachmentsToDrive(admCli, filesById, `Pessoal Admissão — ${employee.nome}`);

      setAdmOpen(false);
      onNotify(
        actor === 'empresa'
          ? 'Admissão cadastrada e enviada para o painel do escritório!'
          : 'Cadastro e solicitação de admissão registrados com sucesso.',
        true,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitTermination = async (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState || readOnly) return;
    if (!termCli || !termDate) {
      onNotify('Informe a empresa e a data prevista de desligamento.');
      return;
    }

    const isManual = termEmpId === '__manual__' || !termEmpId;
    const chosenEmp = !isManual ? employees.find((emp) => emp.id === termEmpId) : undefined;
    const funcName = chosenEmp ? chosenEmp.nome : termManualName.trim();
    if (!funcName) {
      onNotify('Selecione o funcionário ou informe o nome do colaborador.');
      return;
    }

    setSubmitting(true);
    try {
      const { attachments: uploadedDocs, filesById } = await uploadDrafts(termDraftFiles, actor);
      onUpdateState(
        (prev) => {
          const { employees: nextEmps, request } = createTerminationRequest(
            prev.hrEmployees || [],
            {
              cli: termCli,
              employeeId: chosenEmp?.id,
              funcionarioNome: funcName,
              funcionarioCpf: chosenEmp?.cpf || termManualCpf,
              cargo: chosenEmp?.cargo || termManualCargo,
              dataPrevista: termDate,
              motivoRescisao: termReason,
              avisoPrevio: termNotice,
              observacoes: termObs,
              anexos: uploadedDocs,
              ator: actor,
              solicitanteNome: actorName || getClientName(state.c, termCli),
              today,
            },
          );
          return {
            ...prev,
            hrEmployees: nextEmps,
            hrRequests: [...(prev.hrRequests || []), request],
          };
        },
        `Solicitou rescisão de ${funcName} (${getClientName(state.c, termCli)})`,
      );
      syncAttachmentsToDrive(termCli, filesById, `Pessoal Rescisão — ${funcName}`);

      setTermOpen(false);
      onNotify(
        actor === 'empresa'
          ? 'Pedido de rescisão enviado ao painel do escritório!'
          : 'Pedido de rescisão registrado com sucesso.',
        true,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveRequestProcessing = async (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState || !detailReq || actor !== 'escritorio' || readOnly) return;
    setSubmitting(true);
    try {
      const { attachments: uploadedDocs, filesById } = await uploadDrafts(procDraftFiles, 'escritorio');
      onUpdateState(
        (prev) => {
          const next = transitionHrRequest(prev.hrEmployees || [], prev.hrRequests || [], {
            requestId: detailReq.id,
            status: procStatus,
            retornoEscritorio: procFeedback,
            responsavelEscritorio: actorName || 'Escritório',
            novosAnexos: uploadedDocs,
            today,
          });
          return {
            ...prev,
            hrEmployees: next.employees,
            hrRequests: next.requests,
          };
        },
        `Atualizou pedido Pessoal (${detailReq.funcionarioNome}) → ${HR_REQUEST_STATUS_LABELS[procStatus]}`,
      );
      syncAttachmentsToDrive(detailReq.cli, filesById, `Pessoal Retorno — ${detailReq.funcionarioNome}`);
      setDetailReqId(null);
      onNotify('Solicitação do Departamento Pessoal atualizada.', true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEmployeeEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState || !selectedEmp || readOnly) return;
    const salaryNum = Number(empSalario);
    if (!empCargo.trim() || !Number.isFinite(salaryNum) || salaryNum < 0) {
      onNotify('Informe cargo e salário válidos.');
      return;
    }
    const normEmpAddr = normalizeStructuredAddress(empAddress);
    const hasEmpAddr = hasStructuredAddressData(normEmpAddr);
    onUpdateState(
      (prev) => ({
        ...prev,
        hrEmployees: (prev.hrEmployees || []).map((emp) =>
          emp.id === selectedEmp.id
            ? {
                ...emp,
                cargo: empCargo.trim(),
                departamento: empDepto.trim() || undefined,
                salario: salaryNum,
                telefone: empTel.trim() || undefined,
                email: empEmail.trim() || undefined,
                endereco: hasEmpAddr ? formatStructuredAddress(normEmpAddr) : undefined,
                enderecoDetalhado: hasEmpAddr ? normEmpAddr : undefined,
                observacoes: empObs.trim() || undefined,
                atualizadoEm: today,
              }
            : emp,
        ),
      }),
      `Atualizou ficha do funcionário ${selectedEmp.nome}`,
    );
    setEmpEditMode(false);
    onNotify('Cadastro do funcionário atualizado.', true);
  };

  const handleUploadEmployeeFiles = async (
    files: FileList,
    categoria: string,
    referencia?: string,
  ) => {
    if (!onUpdateState || !selectedEmp || readOnly || !files?.length) return;
    const drafts: HrDraftAttachment[] = [];
    for (let i = 0; i < files.length; i++) {
      drafts.push({ id: uid(), file: files[i], categoria, referencia });
    }
    const { attachments: uploaded, filesById } = await uploadDrafts(drafts, actor);
    onUpdateState(
      (prev) => ({
        ...prev,
        hrEmployees: (prev.hrEmployees || []).map((emp) =>
          emp.id === selectedEmp.id
            ? { ...emp, documentos: [...emp.documentos, ...uploaded], atualizadoEm: today }
            : emp,
        ),
      }),
      `Anexou ${uploaded.length} documento(s) (${categoria}) ao cadastro de ${selectedEmp.nome}`,
    );
    syncAttachmentsToDrive(selectedEmp.cli, filesById, `Pessoal Prontuário — ${selectedEmp.nome}`);
    setEmpDocRef('');
    onNotify(`${uploaded.length} documento(s) anexado(s) em "${categoria}".`, true);
  };

  const handleChangeEmployeeDocCategory = (attachmentId: string, nextCategory: string) => {
    if (!onUpdateState || !selectedEmp || readOnly) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        hrEmployees: (prev.hrEmployees || []).map((emp) =>
          emp.id === selectedEmp.id
            ? {
                ...emp,
                documentos: emp.documentos.map((doc) =>
                  doc.id === attachmentId ? { ...doc, categoria: nextCategory } : doc,
                ),
                atualizadoEm: today,
              }
            : emp,
        ),
      }),
      `Alterou categoria de documento de ${selectedEmp.nome} para ${nextCategory}`,
    );
    onNotify(`Documento movido para "${nextCategory}".`, true);
  };

  const handleDeleteEmployeeDoc = (att: HrAttachment) => {
    if (!onUpdateState || !selectedEmp || !canDelete || readOnly) return;
    setDeleteTarget({
      label: `Excluir o documento "${att.nome}" (${att.categoria}) do prontuário de ${selectedEmp.nome}?`,
      onConfirm: async () => {
        await deleteStoredBlob(att.aid);
        onUpdateState(
          (prev) => ({
            ...prev,
            hrEmployees: (prev.hrEmployees || []).map((emp) =>
              emp.id === selectedEmp.id
                ? {
                    ...emp,
                    documentos: emp.documentos.filter((doc) => doc.id !== att.id),
                    atualizadoEm: today,
                  }
                : emp,
            ),
          }),
          `Excluiu documento ${att.nome} do cadastro de ${selectedEmp.nome}`,
        );
        setDeleteTarget(null);
        onNotify('Documento excluído do prontuário.', true);
      },
    });
  };

  const handleDeleteRequest = (req: HrRequest) => {
    if (!onUpdateState || !canDelete || readOnly) return;
    setDeleteTarget({
      label: `Deseja excluir a solicitação de ${req.tipo === 'admissao' ? 'admissão' : 'rescisão'} de ${req.funcionarioNome}?`,
      onConfirm: async () => {
        for (const att of req.anexos) {
          await deleteStoredBlob(att.aid);
        }
        onUpdateState(
          (prev) => ({
            ...prev,
            hrRequests: (prev.hrRequests || []).filter((r) => r.id !== req.id),
          }),
          `Excluiu solicitação Pessoal de ${req.funcionarioNome}`,
        );
        setDeleteTarget(null);
        setDetailReqId(null);
        onNotify('Solicitação excluída.', true);
      },
    });
  };

  const handleDeleteEmployee = (emp: HrEmployee) => {
    if (!onUpdateState || !canDelete || readOnly) return;
    setDeleteTarget({
      label: `Deseja excluir o funcionário "${emp.nome}" e remover seu prontuário de documentos?`,
      onConfirm: async () => {
        for (const att of emp.documentos) {
          await deleteStoredBlob(att.aid);
        }
        onUpdateState(
          (prev) => ({
            ...prev,
            hrEmployees: (prev.hrEmployees || []).filter((e) => e.id !== emp.id),
            hrRequests: (prev.hrRequests || []).map((r) =>
              r.employeeId === emp.id ? { ...r, employeeId: undefined } : r,
            ),
          }),
          `Excluiu funcionário ${emp.nome} (${getClientName(state.c, emp.cli)})`,
        );
        setDeleteTarget(null);
        if (selectedEmpId === emp.id) {
          setSelectedEmpId(null);
        }
        onNotify('Funcionário excluído com sucesso.', true);
      },
    });
  };

  const termCompanyEmployees = employees.filter(
    (e) => e.cli === termCli && e.status === 'ativo',
  );

  return (
    <div className="space-y-4">
      {/* KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="Pedidos em aberto"
          value={String(stats.openRequestsCount)}
          subtitle={
            stats.pendingRequestsCount > 0
              ? `${stats.pendingRequestsCount} pendente(s) · ${stats.inReviewCount} em análise`
              : 'Nenhum pedido pendente'
          }
          accentColor="#B86E00"
        />
        <KpiCard
          title="Funcionários ativos"
          value={String(stats.activeCount)}
          subtitle={`${stats.totalEmployees} registro(s) no quadro`}
          accentColor="#0E7A4F"
        />
        <KpiCard
          title="Em admissão"
          value={String(stats.onboardingCount)}
          subtitle="Aguardando efetivação"
          accentColor="#0B1F40"
        />
        <KpiCard
          title="Em rescisão"
          value={String(stats.terminatingCount)}
          subtitle="Desligamentos em andamento"
          accentColor="#B03A2E"
        />
      </div>

      {/* Main HR Card */}
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-[#F1F3F9] dark:bg-[#17263F] border border-[#E0E4EC] dark:border-[#22314D] flex items-center justify-center shrink-0 text-[#0B1F40] dark:text-[#D4A437]">
              <Briefcase className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                {isGlobalOffice
                  ? 'Departamento Pessoal — Todas as empresas'
                  : 'Pessoal da empresa — Admissões, Rescisões e Funcionários'}
              </h2>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                {actor === 'empresa'
                  ? 'Cadastre novas admissões com documentos ou solicite rescisões diretamente para o escritório.'
                  : 'Gerencie os pedidos de admissão e rescisão enviados pelas empresas e alimente o quadro de funcionários.'}
              </p>
            </div>
          </div>

          {!readOnly && onUpdateState && state.c.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={openPayrollModal}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#8C6A12]/40 dark:border-[#D4A437]/40 bg-[#FDF8EC] dark:bg-[#1D1B14] text-[#8C6A12] dark:text-[#D4A437] px-3.5 py-2 text-xs font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Anexar folha mensal
              </button>
              <button
                type="button"
                onClick={openAdmissionModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold hover:opacity-95 transition cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Nova admissão
              </button>
              <button
                type="button"
                onClick={() => openTerminationModal()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#B03A2E]/35 dark:border-[#F07B6E]/35 bg-white dark:bg-[#17263F] text-[#B03A2E] dark:text-[#F07B6E] px-3.5 py-2 text-xs font-bold hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] transition cursor-pointer whitespace-nowrap"
              >
                <UserMinus className="h-3.5 w-3.5" />
                Solicitar rescisão
              </button>
            </div>
          )}
        </div>

        {/* Sub-tabs & filters */}
        <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFC] dark:bg-[#0D192D] flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-xl bg-[#EEF2F7] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
            <button
              type="button"
              onClick={() => setSubTab('pedidos')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                subTab === 'pedidos'
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              Solicitações ({filteredRequests.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('funcionarios')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                subTab === 'funcionarios'
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              Funcionários ({filteredEmployees.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('folhas')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                subTab === 'folhas'
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              Folhas de pagamento ({filteredPayrolls.length})
            </button>
            {actor === 'escritorio' && (
              <button
                type="button"
                onClick={() => setSubTab('calculadora')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  subTab === 'calculadora'
                    ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                Calculadora & Holerite PDF
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[200px]">
            {subTab !== 'calculadora' && (
              <div className="relative flex-1 max-w-xs min-w-[180px]">
                <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#7D8B9F]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar funcionário, CPF ou cargo..."
                  aria-label="Buscar no Pessoal"
                  className="w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
            )}

            {isGlobalOffice && (
              <select
                value={filterCompany}
                onChange={(e) => setFilterCompany(e.target.value)}
                aria-label="Filtrar por empresa"
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="">Todas as empresas</option>
                {state.c.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            )}

            {subTab === 'pedidos' ? (
              <>
                <select
                  value={filterReqType}
                  onChange={(e) => setFilterReqType(e.target.value as '' | HrRequestType)}
                  aria-label="Filtrar por tipo de pedido"
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="">Todos os tipos</option>
                  <option value="admissao">Admissão</option>
                  <option value="rescisao">Rescisão</option>
                </select>
                <select
                  value={filterReqStatus}
                  onChange={(e) => setFilterReqStatus(e.target.value as '' | HrRequestStatus)}
                  aria-label="Filtrar por situação do pedido"
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="">Todas situações</option>
                  <option value="pendente">Pendente</option>
                  <option value="em_analise">Em análise</option>
                  <option value="concluido">Concluído</option>
                  <option value="cancelado">Cancelado</option>
                </select>
              </>
            ) : subTab === 'funcionarios' ? (
              <select
                value={filterEmpStatus}
                onChange={(e) => setFilterEmpStatus(e.target.value as '' | HrEmployeeStatus)}
                aria-label="Filtrar por situação do funcionário"
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="">Todas situações</option>
                <option value="ativo">Ativo</option>
                <option value="em_admissao">Em admissão</option>
                <option value="em_rescisao">Em rescisão</option>
                <option value="desligado">Desligado</option>
              </select>
            ) : subTab === 'folhas' ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="month"
                  value={filterPayrollComp}
                  onChange={(e) => setFilterPayrollComp(e.target.value)}
                  aria-label="Filtrar competência da folha"
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-semibold"
                />
                {filterPayrollComp && (
                  <button
                    type="button"
                    onClick={() => setFilterPayrollComp('')}
                    className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-bold cursor-pointer"
                  >
                    Todos meses
                  </button>
                )}
              </div>
            ) : null}
          </div>
        </div>

        {/* Table content */}
        {subTab === 'pedidos' && (
          <div className="overflow-x-auto">
            {filteredRequests.length > 0 ? (
              <table className="w-full text-sm border-collapse min-w-[740px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-2.5">Tipo</th>
                    {isGlobalOffice && <th className="px-4 py-2.5">Empresa</th>}
                    <th className="px-4 py-2.5">Colaborador</th>
                    <th className="px-4 py-2.5">Data prevista</th>
                    <th className="px-4 py-2.5">Origem / Anexos</th>
                    <th className="px-4 py-2.5">Situação</th>
                    <th className="px-4 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {filteredRequests.map((req) => {
                    const isAdm = req.tipo === 'admissao';
                    return (
                      <tr
                        key={req.id}
                        className="hover:bg-[#F1F3F9]/50 dark:hover:bg-[#17263F]/50 transition"
                      >
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span
                            className={`text-xs font-extrabold ${
                              isAdm
                                ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                                : 'text-[#B03A2E] dark:text-[#F07B6E]'
                            }`}
                          >
                            {isAdm ? 'Admissão' : 'Rescisão'}
                          </span>
                        </td>
                        {isGlobalOffice && (
                          <td className="px-4 py-2.5 font-semibold max-w-[200px] truncate">
                            {getClientName(state.c, req.cli)}
                          </td>
                        )}
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                            {req.funcionarioNome}
                          </div>
                          <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                            {req.cargo || 'Cargo não informado'}
                            {req.funcionarioCpf ? ` · CPF ${req.funcionarioCpf}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">
                          <div>{formatDate(req.dataPrevista)}</div>
                          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                            Criado {formatDate(req.criadoEm)}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                          <div>
                            {req.solicitadoPor === 'empresa' ? 'Enviado pela empresa' : 'Lançado pelo escritório'}
                          </div>
                          <div className="font-mono-num">
                            {req.anexos.length} arquivo(s) anexado(s)
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <StatusLabel
                            tone={REQUEST_STATUS_TONE[req.status]}
                            label={HR_REQUEST_STATUS_LABELS[req.status]}
                            showCheck={req.status === 'concluido'}
                          />
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openRequestDetail(req)}
                            className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#17263F] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#1F3150] transition cursor-pointer"
                          >
                            {actor === 'escritorio' && !readOnly ? 'Analisar / Tratar' : 'Detalhes'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nenhuma solicitação de admissão ou rescisão registrada para os filtros atuais.
                </p>
                {!readOnly && onUpdateState && state.c.length > 0 && (
                  <button
                    type="button"
                    onClick={openAdmissionModal}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Registrar primeira admissão
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {subTab === 'funcionarios' && (
          <div className="overflow-x-auto">
            {filteredEmployees.length > 0 ? (
              <table className="w-full text-sm border-collapse min-w-[740px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-2.5">Colaborador</th>
                    {isGlobalOffice && <th className="px-4 py-2.5">Empresa</th>}
                    <th className="px-4 py-2.5">Cargo / Contrato</th>
                    <th className="px-4 py-2.5">Admissão</th>
                    <th className="px-4 py-2.5 text-right">Salário</th>
                    <th className="px-4 py-2.5">Situação</th>
                    <th className="px-4 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {filteredEmployees.map((emp) => (
                    <tr
                      key={emp.id}
                      className="hover:bg-[#F1F3F9]/50 dark:hover:bg-[#17263F]/50 transition"
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {emp.nome}
                        </div>
                        <div className="text-xs font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                          CPF {emp.cpf} · {emp.documentos.length} doc(s)
                        </div>
                      </td>
                      {isGlobalOffice && (
                        <td className="px-4 py-2.5 font-semibold max-w-[190px] truncate">
                          {getClientName(state.c, emp.cli)}
                        </td>
                      )}
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{emp.cargo}</div>
                        <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                          {HR_CONTRACT_LABELS[emp.tipoContrato]}
                          {emp.departamento ? ` · ${emp.departamento}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">
                        <div>{formatDate(emp.dataAdmissao)}</div>
                        {emp.dataDesligamento && (
                          <div className="text-[11px] text-[#B03A2E] dark:text-[#F07B6E]">
                            Saída: {formatDate(emp.dataDesligamento)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold font-mono-num whitespace-nowrap">
                        {brl(emp.salario)}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <StatusLabel
                          tone={EMPLOYEE_STATUS_TONE[emp.status]}
                          label={HR_EMPLOYEE_STATUS_LABELS[emp.status]}
                          showCheck={emp.status === 'ativo'}
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEmployeeDetail(emp)}
                            className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#17263F] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#1F3150] transition cursor-pointer"
                          >
                            Ficha / Docs
                          </button>
                          {actor === 'escritorio' && emp.status !== 'desligado' && (
                            <button
                              type="button"
                              onClick={() => {
                                setCalcEmployeeId(emp.id);
                                setSubTab('calculadora');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#8C6A12]/35 dark:border-[#D4A437]/40 px-2.5 py-1 text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:bg-[#FDF8EC] dark:hover:bg-[#1D1B14] transition cursor-pointer"
                            >
                              <Calculator className="h-3 w-3" />
                              Holerite
                            </button>
                          )}
                          {!readOnly && onUpdateState && emp.status === 'ativo' && (
                            <button
                              type="button"
                              onClick={() => openTerminationModal(emp)}
                              className="rounded-lg border border-[#B03A2E]/30 dark:border-[#F07B6E]/35 px-2.5 py-1 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] transition cursor-pointer"
                            >
                              Rescisão
                            </button>
                          )}
                          {!readOnly && onUpdateState && canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDeleteEmployee(emp)}
                              aria-label={`Excluir funcionário ${emp.nome}`}
                              title={`Excluir ${emp.nome}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#B03A2E]/30 dark:border-[#F07B6E]/35 px-2.5 py-1 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] transition cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Excluir
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                Nenhum colaborador encontrado para os filtros selecionados.
              </div>
            )}
          </div>
        )}

        {subTab === 'folhas' && (
          <div className="overflow-x-auto">
            {filteredPayrolls.length > 0 ? (
              <table className="w-full text-sm border-collapse min-w-[740px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-2.5">Competência</th>
                    {isGlobalOffice && <th className="px-4 py-2.5">Empresa</th>}
                    <th className="px-4 py-2.5">Folha / Arquivo anexado</th>
                    <th className="px-4 py-2.5 text-right">Valor / Qtde</th>
                    <th className="px-4 py-2.5">Origem / Portal</th>
                    <th className="px-4 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {filteredPayrolls.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-[#F1F3F9]/50 dark:hover:bg-[#17263F]/50 transition"
                    >
                      <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">
                        <div className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {monthLabel(item.competencia)}
                        </div>
                        <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                          Enviado em {formatDate(item.data)}
                        </div>
                      </td>
                      {isGlobalOffice && (
                        <td className="px-4 py-2.5 font-semibold max-w-[190px] truncate">
                          {getClientName(state.c, item.cli)}
                        </td>
                      )}
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {item.titulo}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                          <span className="rounded bg-[#F1F3F9] dark:bg-[#17263F] px-1.5 py-0.5 text-[10px] font-extrabold text-[#8C6A12] dark:text-[#D4A437]">
                            {fileExtension(item.nome).toUpperCase().slice(0, 4)}
                          </span>
                          <span className="truncate max-w-[260px]">{item.nome}</span>
                          <span className="font-mono-num">({formatFileSize(item.tam)})</span>
                        </div>
                        {item.observacoes && (
                          <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
                            {item.observacoes}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="font-bold">
                          {item.valorTotal !== undefined ? brl(item.valorTotal) : '—'}
                        </div>
                        {item.colaboradoresCount !== undefined && (
                          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                            {item.colaboradoresCount} colaborador(es)
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        <div>
                          {item.enviadoPor === 'empresa' ? 'Enviada pela empresa' : 'Anexada pelo escritório'}
                        </div>
                        <div
                          className={
                            item.vis === false
                              ? 'text-[#B03A2E] dark:text-[#F07B6E] font-bold'
                              : 'text-[#0E7A4F] dark:text-[#4CC38A] font-semibold'
                          }
                        >
                          {item.vis === false ? 'Interna (oculta no portal)' : 'Visível no portal'}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() =>
                            onPreviewFile({
                              mode: 'preview',
                              name: item.nome,
                              url: item.url,
                              aid: item.aid,
                              docId: item.id,
                              driveWebViewLink: item.driveWebViewLink,
                            })
                          }
                          className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                        >
                          Visualizar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadAttachment(item)}
                          className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                        >
                          Baixar
                        </button>
                        {!readOnly && onUpdateState && canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDeletePayroll(item)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer"
                          >
                            Excluir
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center space-y-2.5">
                <p className="text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nenhuma folha de pagamento mensal anexada para os filtros selecionados.
                </p>
                {!readOnly && onUpdateState && state.c.length > 0 && (
                  <button
                    type="button"
                    onClick={openPayrollModal}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Anexar folha de pagamento mensal
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {subTab === 'calculadora' && actor === 'escritorio' && (
          <PayrollCalculatorTab
            state={state}
            scopeClientId={scopeClientId || filterCompany || undefined}
            preselectedEmployeeId={calcEmployeeId}
            onUpdateState={readOnly ? undefined : onUpdateState}
            onSyncFileToClientDrive={onSyncFileToClientDrive}
            onPreviewFile={onPreviewFile}
            onNotify={onNotify}
          />
        )}
      </div>

      {/* Modal: Nova Admissão */}
      <Modal
        open={admOpen}
        title="Nova admissão de funcionário"
        onClose={() => setAdmOpen(false)}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSubmitAdmission} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4A437]/30 bg-[#FAFBFD] dark:bg-[#0D1A2E] px-3 py-2">
            <p className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              Dite os dados do colaborador (nome, CPF, cargo, salário, tipo de contrato e admissão).
            </p>
            <VoiceFormButton
              context={admissionVoiceContext}
              onApplyValues={handleApplyAdmissionVoice}
              sessionKey="nova-admissao-rh"
              compact
              onNotify={onNotify}
              exampleHint="Admita Ana Paula Souza, CPF 12345678900, cargo Analista Fiscal, contrato CLT, salário de quatro mil e duzentos reais, início hoje com vale-transporte e vale-alimentação."
            />
          </div>

          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Preencha os dados do colaborador e anexe os documentos para gerar automaticamente o cadastro e o pedido de admissão no painel do escritório.
          </p>

          {!scopeClientId ? (
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Empresa *
              <select
                required
                value={admCli}
                onChange={(e) => setAdmCli(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {state.c.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Empresa solicitante:{' '}
              <span className="text-[#0B1F40] dark:text-[#F1F3F8]">
                {getClientName(state.c, admCli)}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
              Nome completo do colaborador *
              <input
                required
                value={admNome}
                onChange={(e) => setAdmNome(e.target.value)}
                placeholder="Ex.: Lucas Ferreira Mendes"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <TypedDocumentInput
              label="CPF"
              docType="cpf"
              allowedTypes={['cpf']}
              required
              value={admCpf}
              onChange={setAdmCpf}
            />

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              RG
              <input
                value={admRg}
                onChange={(e) => setAdmRg(e.target.value)}
                placeholder="Número / Órgão emissor"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              PIS / PASEP
              <input
                value={admPis}
                onChange={(e) => setAdmPis(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              CTPS (Número / Série)
              <input
                value={admCtps}
                onChange={(e) => setAdmCtps(e.target.value)}
                placeholder="Digital ou física"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Data de nascimento
              <input
                type="date"
                value={admNasc}
                onChange={(e) => setAdmNasc(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <TypedPhoneInput
              label="Telefone / WhatsApp"
              phoneKind={admPhoneKind}
              onPhoneKindChange={setAdmPhoneKind}
              value={admTel}
              onChange={setAdmTel}
            />

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              E-mail
              <input
                type="email"
                value={admEmail}
                onChange={(e) => setAdmEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

          </div>

          <AddressFields
            value={admAddress}
            onChange={setAdmAddress}
            compact
            showSummaryPreview
            title="Endereço residencial"
          />

          <div className="border-t border-[#E0E4EC] dark:border-[#22314D] pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Cargo / Função *
              <input
                required
                value={admCargo}
                onChange={(e) => setAdmCargo(e.target.value)}
                placeholder="Ex.: Assistente Financeiro"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Departamento / Setor
              <input
                value={admDepto}
                onChange={(e) => setAdmDepto(e.target.value)}
                placeholder="Ex.: Comercial, Administrativo"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Regime contratual *
              <select
                value={admTipo}
                onChange={(e) => setAdmTipo(e.target.value as HrContractType)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {Object.entries(HR_CONTRACT_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Data prevista de admissão *
              <input
                type="date"
                required
                value={admData}
                onChange={(e) => setAdmData(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Salário base (R$) *
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={admSalario}
                onChange={(e) => setAdmSalario(e.target.value)}
                placeholder="0,00"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Dependentes (IR / Sal. Família)
              <input
                type="number"
                min="0"
                value={admDep}
                onChange={(e) => setAdmDep(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Jornada / Horário de trabalho
              <input
                value={admJornada}
                onChange={(e) => setAdmJornada(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Dados bancários / Chave Pix
              <input
                value={admBanco}
                onChange={(e) => setAdmBanco(e.target.value)}
                placeholder="Banco, agência, conta ou Pix"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <div className="sm:col-span-2 flex flex-wrap gap-5 pt-1 text-xs font-semibold">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={admVt}
                  onChange={(e) => setAdmVt(e.target.checked)}
                  className="h-4 w-4 accent-[#0B1F40]"
                />
                Vale-transporte
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={admVa}
                  onChange={(e) => setAdmVa(e.target.checked)}
                  className="h-4 w-4 accent-[#0B1F40]"
                />
                Vale-alimentação / refeição
              </label>
            </div>
          </div>

          {/* Admission attachments */}
          <div className="border-t border-[#E0E4EC] dark:border-[#22314D] pt-3">
            <HrAttachmentPicker
              selectedCategory={admCat}
              onCategoryChange={setAdmCat}
              referencia={admDocRef}
              onReferenciaChange={setAdmDocRef}
              title="Documentos da admissão (Contrato, RG/CPF, CTPS, ASO)"
              selectAriaLabel="Categoria do anexo de admissão"
              buttonLabel="Anexar documento(s)"
              onFilesSelected={(files, categoria, ref) =>
                addDraftFiles(files, categoria, setAdmDraftFiles, ref)
              }
              drafts={admDraftFiles}
              onChangeDraftCategory={(draftId, nextCat) =>
                setAdmDraftFiles((prev) =>
                  prev.map((d) => (d.id === draftId ? { ...d, categoria: nextCat } : d)),
                )
              }
              onRemoveDraft={(draftId) =>
                setAdmDraftFiles((prev) => prev.filter((x) => x.id !== draftId))
              }
            />
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Observações
            <textarea
              rows={2}
              value={admObs}
              onChange={(e) => setAdmObs(e.target.value)}
              placeholder="Detalhes adicionais sobre salário, experiência ou benefícios..."
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          {actor === 'escritorio' && (
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={admActivateNow}
                onChange={(e) => setAdmActivateNow(e.target.checked)}
                className="h-4 w-4 accent-[#0B1F40]"
              />
              Efetivar cadastro imediatamente como funcionário ativo (dispensar fila pendente)
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAdmOpen(false)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer disabled:opacity-60"
            >
              {submitting
                ? 'Enviando...'
                : actor === 'empresa'
                  ? 'Cadastrar e enviar ao escritório'
                  : 'Salvar admissão'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Solicitar Rescisão */}
      <Modal
        open={termOpen}
        title="Solicitar rescisão / desligamento"
        onClose={() => setTermOpen(false)}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSubmitTermination} className="space-y-4">
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Gere o pedido de rescisão trabalhista para análise e emissão de guias/TRCT no painel do escritório.
          </p>

          {!scopeClientId && (
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Empresa *
              <select
                required
                value={termCli}
                onChange={(e) => {
                  const nextCli = e.target.value;
                  setTermCli(nextCli);
                  const firstEmp = employees.find((x) => x.cli === nextCli && x.status === 'ativo');
                  setTermEmpId(firstEmp?.id || '__manual__');
                }}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {state.c.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Colaborador *
            <select
              value={termEmpId}
              onChange={(e) => setTermEmpId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            >
              {termCompanyEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.nome} — {emp.cargo} ({emp.cpf})
                </option>
              ))}
              <option value="__manual__">Informar colaborador manualmente...</option>
            </select>
          </label>

          {termEmpId === '__manual__' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
                Nome completo *
                <input
                  required
                  value={termManualName}
                  onChange={(e) => setTermManualName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
              <TypedDocumentInput
                label="CPF"
                docType="cpf"
                allowedTypes={['cpf']}
                value={termManualCpf}
                onChange={setTermManualCpf}
              />
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Cargo
                <input
                  value={termManualCargo}
                  onChange={(e) => setTermManualCargo(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Data prevista de desligamento *
              <input
                type="date"
                required
                value={termDate}
                onChange={(e) => setTermDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Aviso prévio *
              <select
                value={termNotice}
                onChange={(e) => setTermNotice(e.target.value as HrNoticeType)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {Object.entries(HR_NOTICE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
              Motivo da rescisão *
              <select
                value={termReason}
                onChange={(e) => setTermReason(e.target.value as HrTerminationReason)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {Object.entries(HR_TERMINATION_REASON_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="border-t border-[#E0E4EC] dark:border-[#22314D] pt-3">
            <HrAttachmentPicker
              selectedCategory={termCat}
              onCategoryChange={setTermCat}
              referencia={termDocRef}
              onReferenciaChange={setTermDocRef}
              title="Anexos da rescisão (TRCT, FGTS, Carta de demissão, Aviso)"
              selectAriaLabel="Categoria do anexo de rescisão"
              buttonLabel="Anexar documento(s)"
              onFilesSelected={(files, categoria, ref) =>
                addDraftFiles(files, categoria, setTermDraftFiles, ref)
              }
              drafts={termDraftFiles}
              onChangeDraftCategory={(draftId, nextCat) =>
                setTermDraftFiles((prev) =>
                  prev.map((d) => (d.id === draftId ? { ...d, categoria: nextCat } : d)),
                )
              }
              onRemoveDraft={(draftId) =>
                setTermDraftFiles((prev) => prev.filter((x) => x.id !== draftId))
              }
            />
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Observações e informações para cálculo
            <textarea
              rows={2}
              value={termObs}
              onChange={(e) => setTermObs(e.target.value)}
              placeholder="Faltas no período, horas extras, descontos ou orientações..."
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTermOpen(false)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-[#B03A2E] text-white px-4 py-2 text-sm font-bold cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Enviando...' : 'Gerar pedido de rescisão'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Detalhes / Tratativa do Pedido de RH */}
      <Modal
        open={Boolean(detailReq)}
        title={
          detailReq
            ? `${detailReq.tipo === 'admissao' ? 'Pedido de Admissão' : 'Pedido de Rescisão'} — ${detailReq.funcionarioNome}`
            : ''
        }
        onClose={() => setDetailReqId(null)}
        maxWidthClass="max-w-2xl"
      >
        {detailReq && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFC] dark:bg-[#0D192D] p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div>
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Empresa:</span>{' '}
                <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">
                  {getClientName(state.c, detailReq.cli)}
                </strong>
              </div>
              <div>
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Situação:</span>{' '}
                <StatusLabel
                  tone={REQUEST_STATUS_TONE[detailReq.status]}
                  label={HR_REQUEST_STATUS_LABELS[detailReq.status]}
                  showCheck={detailReq.status === 'concluido'}
                />
              </div>
              <div>
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Colaborador:</span>{' '}
                <strong>{detailReq.funcionarioNome}</strong>
              </div>
              <div className="font-mono-num">
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">CPF:</span>{' '}
                <strong>{detailReq.funcionarioCpf || '—'}</strong>
              </div>
              <div>
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Cargo:</span>{' '}
                <strong>{detailReq.cargo || '—'}</strong>
              </div>
              <div className="font-mono-num">
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Data prevista:</span>{' '}
                <strong>{formatDate(detailReq.dataPrevista)}</strong>
              </div>
              {detailReq.salario !== undefined && (
                <div className="font-mono-num">
                  <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Salário:</span>{' '}
                  <strong>{brl(detailReq.salario)}</strong>
                </div>
              )}
              <div>
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Origem:</span>{' '}
                <strong>
                  {detailReq.solicitadoPor === 'empresa' ? 'Portal da empresa' : 'Escritório'}
                </strong>
              </div>
              {detailReq.motivoRescisao && (
                <div className="sm:col-span-2">
                  <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Motivo:</span>{' '}
                  <strong>{HR_TERMINATION_REASON_LABELS[detailReq.motivoRescisao]}</strong>
                  {detailReq.avisoPrevio && ` · ${HR_NOTICE_LABELS[detailReq.avisoPrevio]}`}
                </div>
              )}
              {detailReq.observacoes && (
                <div className="sm:col-span-2 pt-1 border-t border-[#E0E4EC] dark:border-[#22314D]">
                  <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Observações:</span>{' '}
                  {detailReq.observacoes}
                </div>
              )}
            </div>

            {/* Attached documents grouped by category */}
            <div className="space-y-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                Documentos anexados ({detailReq.anexos.length})
              </h4>
              <HrGroupedDocuments
                attachments={detailReq.anexos}
                emptyMessage="Nenhum documento anexado até o momento."
                readOnly
                onPreviewFile={onPreviewFile}
                onDownloadAttachment={handleDownloadAttachment}
              />
            </div>

            {/* Office feedback view for Company, or Processing form for Office */}
            {actor === 'empresa' || readOnly ? (
              <div className="space-y-2 border-t border-[#E0E4EC] dark:border-[#22314D] pt-3 text-xs">
                <div className="font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                  Retorno do escritório
                </div>
                <p className="rounded-xl bg-[#F4F6FA] dark:bg-[#0A1424] p-3 text-sm">
                  {detailReq.retornoEscritorio ||
                    'Solicitação registrada e aguardando conferência pela equipe do escritório.'}
                </p>
              </div>
            ) : (
              <form
                onSubmit={handleSaveRequestProcessing}
                className="space-y-3 border-t border-[#E0E4EC] dark:border-[#22314D] pt-3"
              >
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                  Atendimento pelo escritório
                </div>

                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Atualizar situação
                  <select
                    value={procStatus}
                    onChange={(e) => setProcStatus(e.target.value as HrRequestStatus)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  >
                    <option value="pendente">Pendente</option>
                    <option value="em_analise">Em análise</option>
                    <option value="concluido">
                      Concluído ({detailReq.tipo === 'admissao' ? 'ativar funcionário' : 'efetivar desligamento'})
                    </option>
                    <option value="cancelado">Cancelado</option>
                  </select>
                </label>

                <HrAttachmentPicker
                  selectedCategory={procCat}
                  onCategoryChange={setProcCat}
                  referencia={procDocRef}
                  onReferenciaChange={setProcDocRef}
                  title="Anexar documentos de retorno ao colaborador / empresa"
                  selectAriaLabel="Categoria do documento de retorno"
                  buttonLabel="Anexar retorno"
                  onFilesSelected={(files, categoria, ref) =>
                    addDraftFiles(files, categoria, setProcDraftFiles, ref)
                  }
                  drafts={procDraftFiles}
                  onChangeDraftCategory={(draftId, nextCat) =>
                    setProcDraftFiles((prev) =>
                      prev.map((d) => (d.id === draftId ? { ...d, categoria: nextCat } : d)),
                    )
                  }
                  onRemoveDraft={(draftId) =>
                    setProcDraftFiles((prev) => prev.filter((x) => x.id !== draftId))
                  }
                />

                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Parecer / protocolo eSocial / retorno para a empresa
                  <textarea
                    rows={2}
                    value={procFeedback}
                    onChange={(e) => setProcFeedback(e.target.value)}
                    placeholder="Ex.: Evento S-2200 transmitido; contrato e exames anexados."
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  {canDelete ? (
                    <button
                      type="button"
                      onClick={() => handleDeleteRequest(detailReq)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Excluir pedido
                    </button>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDetailReqId(null)}
                      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
                    >
                      Fechar
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
                    >
                      {submitting ? 'Salvando...' : 'Salvar atendimento'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        )}
      </Modal>

      {/* Modal: Ficha do Funcionário */}
      <Modal
        open={Boolean(selectedEmp)}
        title={selectedEmp ? `Ficha do colaborador — ${selectedEmp.nome}` : ''}
        onClose={() => setSelectedEmpId(null)}
        maxWidthClass="max-w-2xl"
      >
        {selectedEmp && (
          <div className="space-y-4">
            {!empEditMode ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFC] dark:bg-[#0D192D] p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Empresa:</span>{' '}
                    <strong>{getClientName(state.c, selectedEmp.cli)}</strong>
                  </div>
                  <div>
                    <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Situação:</span>{' '}
                    <StatusLabel
                      tone={EMPLOYEE_STATUS_TONE[selectedEmp.status]}
                      label={HR_EMPLOYEE_STATUS_LABELS[selectedEmp.status]}
                      showCheck={selectedEmp.status === 'ativo'}
                    />
                  </div>
                  <div className="font-mono-num">
                    <span className="text-[#4B5A73] dark:text-[#B3BFD3]">CPF:</span>{' '}
                    <strong>{selectedEmp.cpf}</strong>
                  </div>
                  <div>
                    <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Cargo:</span>{' '}
                    <strong>{selectedEmp.cargo}</strong>
                  </div>
                  <div>
                    <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Contrato:</span>{' '}
                    <strong>{HR_CONTRACT_LABELS[selectedEmp.tipoContrato]}</strong>
                  </div>
                  <div className="font-mono-num">
                    <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Admissão:</span>{' '}
                    <strong>{formatDate(selectedEmp.dataAdmissao)}</strong>
                  </div>
                  <div className="font-mono-num">
                    <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Salário:</span>{' '}
                    <strong>{brl(selectedEmp.salario)}</strong>
                  </div>
                  <div>
                    <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Jornada:</span>{' '}
                    <strong>{selectedEmp.jornada || '—'}</strong>
                  </div>
                  {(selectedEmp.telefone || selectedEmp.email) && (
                    <div className="sm:col-span-2">
                      <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Contato:</span>{' '}
                      {[selectedEmp.telefone, selectedEmp.email].filter(Boolean).join(' · ')}
                    </div>
                  )}
                  {(selectedEmp.enderecoDetalhado || selectedEmp.endereco) && (
                    <div className="sm:col-span-2">
                      <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Endereço:</span>{' '}
                      {formatStructuredAddress(selectedEmp.enderecoDetalhado, selectedEmp.endereco)}
                    </div>
                  )}
                  {selectedEmp.observacoes && (
                    <div className="sm:col-span-2 border-t border-[#E0E4EC] dark:border-[#22314D] pt-1.5">
                      <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Observações:</span>{' '}
                      {selectedEmp.observacoes}
                    </div>
                  )}
                </div>

                {!readOnly && onUpdateState && (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDeleteEmployee(selectedEmp)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#B03A2E]/35 px-3 py-1.5 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Excluir funcionário
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEmpEditMode(true)}
                      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3 py-1.5 text-xs font-bold cursor-pointer"
                    >
                      Editar dados
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleSaveEmployeeEdit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Cargo *
                    <input
                      required
                      value={empCargo}
                      onChange={(e) => setEmpCargo(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Departamento
                    <input
                      value={empDepto}
                      onChange={(e) => setEmpDepto(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Salário (R$) *
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={empSalario}
                      onChange={(e) => setEmpSalario(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                    />
                  </label>
                  <TypedPhoneInput
                    label="Telefone"
                    phoneKind={empPhoneKind}
                    onPhoneKindChange={setEmpPhoneKind}
                    value={empTel}
                    onChange={setEmpTel}
                  />
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
                    E-mail
                    <input
                      type="email"
                      value={empEmail}
                      onChange={(e) => setEmpEmail(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <div className="sm:col-span-2">
                    <AddressFields
                      value={empAddress}
                      onChange={setEmpAddress}
                      compact
                      showSummaryPreview
                      title="Endereço residencial"
                    />
                  </div>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
                    Observações
                    <textarea
                      rows={2}
                      value={empObs}
                      onChange={(e) => setEmpObs(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEmpEditMode(false)}
                    className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3 py-1.5 text-xs font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold cursor-pointer"
                  >
                    Salvar alterações
                  </button>
                </div>
              </form>
            )}

            {/* Employee Document Vault grouped by category */}
            <div className="border-t border-[#E0E4EC] dark:border-[#22314D] pt-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                  Prontuário de documentos por categoria ({selectedEmp.documentos.length})
                </h4>
              </div>

              {!readOnly && onUpdateState && (
                <HrAttachmentPicker
                  selectedCategory={empDocCat}
                  onCategoryChange={setEmpDocCat}
                  referencia={empDocRef}
                  onReferenciaChange={setEmpDocRef}
                  title="Adicionar documento ao prontuário"
                  selectAriaLabel="Tipo de documento do colaborador"
                  buttonLabel="Anexar ao prontuário"
                  onFilesSelected={handleUploadEmployeeFiles}
                />
              )}

              <HrGroupedDocuments
                attachments={selectedEmp.documentos}
                emptyMessage="Nenhum documento anexado ao prontuário deste colaborador. Selecione o tipo acima (ex.: Holerite, Informe de Rendimentos, Contrato, FGTS) para começar."
                readOnly={readOnly || !onUpdateState}
                canDelete={canDelete}
                onPreviewFile={onPreviewFile}
                onDownloadAttachment={handleDownloadAttachment}
                onChangeCategory={handleChangeEmployeeDocCategory}
                onDeleteAttachment={handleDeleteEmployeeDoc}
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Anexar Folha de Pagamento Mensal */}
      <Modal
        open={payrollModalOpen}
        title="Anexar folha de pagamento mensal"
        onClose={() => setPayrollModalOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSubmitPayroll} className="space-y-4">
          {!scopeClientId ? (
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Empresa *
              <select
                required
                value={payCli}
                onChange={(e) => setPayCli(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {state.c.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Empresa:{' '}
              <span className="text-[#0B1F40] dark:text-[#F1F3F8]">
                {getClientName(state.c, payCli)}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Competência (Mês/Ano) *
              <input
                type="month"
                required
                value={payComp}
                onChange={(e) => setPayComp(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Tipo / Descrição da folha *
              <input
                list="hr-payroll-types"
                required
                value={payTitulo}
                onChange={(e) => setPayTitulo(e.target.value)}
                placeholder="Ex.: Folha Mensal Regular"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
              <datalist id="hr-payroll-types">
                {HR_PAYROLL_TYPES.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Valor total líquido (R$)
              <input
                type="number"
                step="0.01"
                min="0"
                value={payValorTotal}
                onChange={(e) => setPayValorTotal(e.target.value)}
                placeholder="Opcional"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Qtde. colaboradores na folha
              <input
                type="number"
                min="0"
                value={payColabs}
                onChange={(e) => setPayColabs(e.target.value)}
                placeholder="Opcional"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Observações
            <input
              value={payObs}
              onChange={(e) => setPayObs(e.target.value)}
              placeholder="Ex.: Holerites + resumo de encargos INSS/FGTS"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Arquivo(s) da folha de pagamento (PDF, Excel, CSV, ZIP) *
              </span>
              <button
                type="button"
                onClick={() => payFileRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                <Paperclip className="h-3.5 w-3.5" />
                Selecionar arquivo(s)
              </button>
              <input
                ref={payFileRef}
                type="file"
                multiple
                accept=".pdf,.xlsx,.xls,.csv,.txt,.zip,.png,.jpg,.jpeg"
                className="hidden"
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  if (files.length) setPayFiles((prev) => [...prev, ...files]);
                  e.target.value = '';
                }}
              />
            </div>

            {payFiles.length > 0 && (
              <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] divide-y divide-[#E0E4EC] dark:divide-[#22314D] text-xs">
                {payFiles.map((f, idx) => (
                  <div key={`${f.name}-${idx}`} className="px-3 py-1.5 flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">
                      {f.name} ({formatFileSize(f.size)})
                    </span>
                    <button
                      type="button"
                      onClick={() => setPayFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-[#B03A2E] dark:text-[#F07B6E] font-bold cursor-pointer"
                    >
                      Remover
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {actor === 'escritorio' && (
            <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
              <input
                type="checkbox"
                checked={payVis}
                onChange={(e) => setPayVis(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              Disponibilizar folha no Portal do Cliente
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayrollModalOpen(false)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Enviando...' : 'Anexar folha'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={deleteTarget?.label}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget?.onConfirm()}
      />
    </div>
  );
}
