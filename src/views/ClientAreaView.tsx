import { DragEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileSignature,
  FileText,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Link2,
  Newspaper,
  PenTool,
  Pencil,
  Plus,
  ReceiptText,
  RefreshCw,
  Trash2,
  Truck,
  Upload,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  AccountingSubView,
  AppState,
  ClientAreaSubView,
  ClientUploadItem,
  DocDirection,
  DocumentItem,
  DocumentType,
  InformationVisibility,
  PortalPermissions,
  UserRole,
} from '../types/apex';
import { isolatePortalAppState } from '../utils/companyScope';
import { resolveDocumentVisibility } from '../utils/governancePermissions';
import {
  buildWhatsAppUrl,
  DEFAULT_DOCUMENT_TYPES,
  DEFAULT_PERMISSIONS,
  getDocCategory,
  getDocDirection,
  getValidityInfo,
  sumValues,
} from '../utils/finance';
import {
  brl,
  fileExtension,
  formatDate,
  formatFileSize,
  formatReference,
  getFileKind,
  todayIso,
  uid,
} from '../utils/format';
import {
  buildClientPortalLink,
  buildCompanyUserRegistrationLink,
  ensurePortalToken,
  getClientPortalToken,
} from '../utils/portalAccess';
import { formatSloganText } from '../utils/brandMedia';
import { ClientDriveSyncHandler, GoogleDriveUser } from '../utils/googleDrive';
import {
  deleteStoredBlob,
  resolveStoredBlobUrl,
  storeUploadedBlob,
} from '../utils/storage';
import { VoiceFormButton } from '../components/VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../types/voiceForm';
import { downloadDocumentWithRecovery } from '../utils/documentRecovery';
import { BrandCustomizationModal } from '../components/BrandCustomizationModal';
import { BrandLogo } from '../components/BrandLogo';
import { ClientRadarHub } from '../components/ClientRadarHub';
import { ClientFinancialHubDashboard } from '../components/ClientFinancialHubDashboard';
import { ClientFinancialPortalWorkspace } from '../components/ClientFinancialPortalWorkspace';
import { ClientReceivedQuotesSection } from '../components/ClientReceivedQuotesSection';
import { CompanyCustomersWorkspace } from '../components/CompanyCustomersWorkspace';
import { SuppliersWorkspace } from '../components/SuppliersWorkspace';
import { UnifiedReportsCenterPanel } from '../components/UnifiedReportsCenterPanel';
import { resolveCompanyCustomersForCompany } from '../utils/companyCustomers';
import {
  DEFAULT_RADAR_CURATION_CATALOG,
  getRadarNicheShortLabel,
  isClientRadarEnabled,
  resolveClientTargetNiches,
  resolveClientVisibleRadarItems,
} from '../utils/documentTemplates';
import { getClientAreaOfficeQuotes } from '../utils/quotes';
import { ClientMirrorTab } from '../components/ClientMirrorTab';
import { ClientPlansAndContractsPanel } from '../components/ClientPlansAndContractsPanel';
import { PreviewTarget } from '../components/FilePreviewModal';
import { ConfirmDeleteModal, Modal } from '../components/Modal';
import { QuotesWorkspace } from '../components/QuotesWorkspace';
import { ReceiptsHubWorkspace } from '../components/ReceiptsHubWorkspace';
import { KpiCard, StatusLabel } from '../components/StatusBadge';
import { TutorialAccessManagerPanel } from '../components/TutorialAccessManagerPanel';
import { resolveVisibleClientTutorials } from '../utils/tutorialCatalog';
import { useSigningUser } from '../contexts/SigningUserContext';
import { OwnManualSignatureModal } from '../components/OwnManualSignatureModal';
import {
  buildUserManualSignatureAuditMessage,
  isUserManualSignatureAuthorizedForCompany,
} from '../utils/userManualSignature';

interface ClientAreaViewProps {
  state: AppState;
  selectedClientId: string;
  requestedSubTab?: ClientAreaSubView;
  actorName?: string;
  currentUserRole?: UserRole;
  isCompanyRestricted?: boolean;
  canDelete: boolean;
  driveUser?: GoogleDriveUser | null;
  hasDriveToken?: boolean;
  onOpenClientDriveModal?: (clientId: string) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
  onSelectClient: (clientId: string) => void;
  onOpenClientSimulator?: (clientId: string) => void;
  onOpenPessoal?: () => void;
  onOpenAccounting?: (sub?: AccountingSubView) => void;
  onOpenClientInCrm?: (clientId: string) => void;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function ClientAreaView({
  state,
  selectedClientId,
  requestedSubTab,
  actorName = 'Equipe APEX',
  currentUserRole = 'auditor',
  isCompanyRestricted = false,
  canDelete,
  hasDriveToken = false,
  onOpenClientDriveModal,
  onSyncFileToClientDrive,
  onSelectClient,
  onOpenClientSimulator,
  onOpenPessoal,
  onOpenAccounting,
  onOpenClientInCrm,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: ClientAreaViewProps) {
  const today = todayIso();
  const quickFileInputRef = useRef<HTMLInputElement>(null);

  const [subTab, setSubTab] = useState<ClientAreaSubView>(
    requestedSubTab || (isCompanyRestricted ? 'painel_financeiro' : 'painel_financeiro'),
  );

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
    }
  }, [requestedSubTab]);
  const [dirFilter, setDirFilter] = useState<'' | DocDirection>('');
  const [dragging, setDragging] = useState(false);
  const [emissionSubTab, setEmissionSubTab] = useState<'recibos' | 'orcamentos'>('recibos');
  const [openNewCustomerSignal, setOpenNewCustomerSignal] = useState(0);

  // Guides filters
  const [gTypeFilter, setGTypeFilter] = useState('');
  const [gStatusFilter, setGStatusFilter] = useState('');
  const [gSearch, setGSearch] = useState('');

  // All files filters
  const [allSearch, setAllSearch] = useState('');
  const [allTypeFilter, setAllTypeFilter] = useState('');
  const [allGroupBy, setAllGroupBy] = useState<'tipo' | 'dir' | 'none'>('tipo');
  const [allCatFilter, setAllCatFilter] = useState('');
  const [allFmtFilter, setAllFmtFilter] = useState('');

  // Modals
  const [docModal, setDocModal] = useState<{
    open: boolean;
    cat: 'doc' | 'guia';
    editing?: DocumentItem;
    replacing?: DocumentItem;
    defaultTypeId?: string;
  }>({ open: false, cat: 'doc' });
  const [typeModal, setTypeModal] = useState<{
    open: boolean;
    cat: 'doc' | 'guia';
    editing?: DocumentType;
  }>({ open: false, cat: 'doc' });
  const { currentUser: signingUser, isInternalOfficeUser, isRealMaster } = useSigningUser();
  const [brandModalOpen, setBrandModalOpen] = useState(false);
  const [ownSignatureModalOpen, setOwnSignatureModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ label: string; onConfirm: () => void } | null>(null);

  // Document form fields
  const [dTypeId, setDTypeId] = useState('');
  const [dFile, setDFile] = useState<File | null>(null);
  const [dDir, setDDir] = useState<DocDirection>('r');
  const [dRef, setDRef] = useState('');
  const [dDesc, setDDesc] = useState('');
  const [dVenc, setDVenc] = useState(today);
  const [dValor, setDValor] = useState('');
  const [dPaid, setDPaid] = useState(false);
  const [dVis, setDVis] = useState(true);
  const [dVisibilidade, setDVisibilidade] = useState<InformationVisibility>('compartilhado');

  // Type form fields
  const [tNome, setTNome] = useState('');
  const [tMulti, setTMulti] = useState(true);
  const [tRl, setTRl] = useState('Data do documento');
  const [tRt, setTRt] = useState<'date' | 'text'>('date');

  const docTypes = state.tp.filter((t) => t.cat === 'doc');
  const guideTypes = state.tp.filter((t) => t.cat === 'guia');
  const client = state.c.find((c) => c.id === selectedClientId) || state.c[0];

  const docVoiceContext = useMemo<VoiceFormContext>(() => {
    const isGuide = docModal.cat === 'guia';
    const availableTypes = isGuide ? guideTypes : docTypes;
    return {
      moduleId: isGuide ? 'area_cliente_guia' : 'area_cliente_doc',
      moduleTitle: isGuide ? 'Área do Cliente — Guias' : 'Área do Cliente — Documentos',
      operationLabel: docModal.editing
        ? `Edição de ${isGuide ? 'guia' : 'documento'} (${client?.nome || 'Empresa'})`
        : `Cadastro de ${isGuide ? 'guia de pagamento' : 'documento'} (${client?.nome || 'Empresa'})`,
      purpose: `Preencher os dados de ${isGuide ? 'uma guia de pagamento' : 'um documento'} na Área do Cliente com tipo, direção, referência e observações.`,
      todayIso: today,
      fields: [
        {
          key: 'typeId',
          label: isGuide ? 'Tipo da guia' : 'Tipo do documento',
          type: 'select',
          required: true,
          options: availableTypes.map((t) => ({ value: t.id, label: t.nome })),
        },
        {
          key: 'dir',
          label: 'Origem / Direção',
          type: 'select',
          options: [
            { value: 'r', label: 'Recebido do cliente' },
            { value: 'e', label: 'Enviado ao cliente' },
          ],
        },
        { key: 'ref', label: 'Data / Competência de referência', type: 'text' },
        { key: 'desc', label: 'Descrição / Observação do documento', type: 'textarea' },
        ...(isGuide
          ? [
              { key: 'venc', label: 'Data de vencimento da guia', type: 'date' as const },
              { key: 'valor', label: 'Valor da guia (R$)', type: 'currency' as const },
              { key: 'paid', label: 'Guia já paga?', type: 'boolean' as const },
            ]
          : []),
      ],
      currentValues: {
        typeId: dTypeId,
        dir: dDir,
        ref: dRef,
        desc: dDesc,
        venc: dVenc,
        valor: dValor,
        paid: dPaid,
      },
    };
  }, [docModal.cat, docModal.editing, guideTypes, docTypes, client?.nome, today, dTypeId, dDir, dRef, dDesc, dVenc, dValor, dPaid]);

  const handleApplyDocVoice = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);
    if (applied.has('typeId') && v.typeId) setDTypeId(String(v.typeId));
    if (applied.has('dir') && (v.dir === 'r' || v.dir === 'e')) setDDir(v.dir);
    if (applied.has('ref')) setDRef(String(v.ref || ''));
    if (applied.has('desc')) setDDesc(String(v.desc || ''));
    if (applied.has('venc') && v.venc) setDVenc(String(v.venc));
    if (applied.has('valor')) setDValor(String(v.valor ?? ''));
    if (applied.has('paid') && typeof v.paid === 'boolean') setDPaid(v.paid);
  };

  if (!client) {
    return (
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
        Cadastre um cliente primeiro em Clientes para gerenciar documentos e guias.
      </div>
    );
  }

  const isolatedClientState = isolatePortalAppState(state, client.id);
  const clientDocsAll = isolatedClientState.d;
  const pendingUploads = state.clientUploads.filter((u) => u.cli === client.id);

  const countAll = clientDocsAll.length;
  const countReceived = clientDocsAll.filter((d) => getDocDirection(d) === 'r').length;
  const countSent = clientDocsAll.filter((d) => getDocDirection(d) === 'e').length;

  const docsMatchingDir = clientDocsAll.filter((d) => !dirFilter || getDocDirection(d) === dirFilter);
  const companyDocsAll = clientDocsAll.filter((d) => getDocCategory(d) === 'doc');
  const companyDocs = docsMatchingDir.filter((d) => getDocCategory(d) === 'doc');
  const attachedDocTypes = docTypes.filter((dt) => companyDocs.some((d) => d.tp === dt.id));
  const guides = docsMatchingDir
    .filter((d) => getDocCategory(d) === 'guia')
    .sort((a, b) => (a.venc || '').localeCompare(b.venc || ''));

  const deliveredTypeIds = new Set(companyDocsAll.map((d) => d.tp).filter(Boolean));
  const coreDocTypes = docTypes.filter((t) => t.id !== 'outros');
  const missingTypes = coreDocTypes.filter((t) => !deliveredTypeIds.has(t.id));

  let expiredCount = 0;
  let expiring30Count = 0;
  companyDocs.forEach((d) => {
    const dt = state.tp.find((t) => t.id === d.tp);
    const v = getValidityInfo(dt, d.ref, today);
    if (v?.tone === 'v') expiredCount++;
    if (v?.tone === 'a') expiring30Count++;
  });

  const missingDefaultsCount = DEFAULT_DOCUMENT_TYPES.filter(
    (dt) => !state.tp.some((existing) => existing.id === dt.id),
  ).length;

  const openDocModal = (opts: {
    cat: 'doc' | 'guia';
    editing?: DocumentItem;
    replacing?: DocumentItem;
    defaultTypeId?: string;
  }) => {
    const target = opts.editing || opts.replacing;
    const defaultList = opts.cat === 'guia' ? guideTypes : docTypes;
    setDTypeId(target?.tp || opts.defaultTypeId || defaultList[0]?.id || 'outros');
    setDFile(null);
    setDDir(target ? getDocDirection(target) : opts.cat === 'guia' ? 'e' : 'r');
    setDRef(target?.ref || (opts.cat === 'guia' ? today.slice(0, 7) : ''));
    setDDesc(target?.desc || '');
    setDVenc(target?.venc || today);
    setDValor(target?.valor ? String(target.valor) : '');
    const resolvedVis = target ? resolveDocumentVisibility(target) : 'compartilhado';
    setDPaid(target?.gst === 'g');
    setDVis(resolvedVis === 'compartilhado');
    setDVisibilidade(resolvedVis);
    setDocModal({ open: true, ...opts });
  };

  const openTypeModal = (cat: 'doc' | 'guia', editing?: DocumentType) => {
    setTNome(editing?.nome || '');
    setTMulti(editing ? editing.multi : true);
    setTRl(editing?.rl || 'Data do documento');
    setTRt(editing?.rt || 'date');
    setTypeModal({ open: true, cat, editing });
  };

  const handleSaveDoc = async (e: FormEvent) => {
    e.preventDefault();
    const { cat, editing, replacing } = docModal;
    if (!editing && !dFile) {
      onNotify('Selecione o arquivo para enviar.');
      return;
    }

    let aid = editing?.aid || '';
    let url = editing?.url || '';
    let tam = editing?.tam || 0;
    let fileName = editing?.nome || '';

    if (dFile) {
      aid = uid();
      const stored = await storeUploadedBlob(aid, dFile);
      url = stored.url;
      tam = stored.sizeBytes;
      fileName = dFile.name;
    }

    let syncedDocId = '';
    if (replacing) {
      syncedDocId = replacing.id;
      await deleteStoredBlob(replacing.aid);
      onUpdateState(
        (prev) => ({
          ...prev,
          d: prev.d.map((d) =>
            d.id === replacing.id
              ? {
                  ...d,
                  nome: fileName,
                  aid,
                  url,
                  tam,
                  tp: dTypeId,
                  dir: dDir,
                  ref: dRef.trim(),
                  desc: dDesc.trim(),
                  venc: cat === 'guia' ? dVenc : d.venc,
                  valor: cat === 'guia' ? Number(dValor || 0) : d.valor,
                  gst: cat === 'guia' ? (dPaid ? 'g' : 'p') : d.gst,
                  vis: dVisibilidade === 'compartilhado',
                  visibilidade: dVisibilidade,
                  conferencia: dVisibilidade === 'aguardando_aprovacao' ? 'pendente_conferencia' : 'conferido',
                  atualizadoPor: actorName,
                  atualizadoEm: today,
                  data: today,
                }
              : d,
          ),
        }),
        `Substituiu documento ${fileName} de ${client.nome}`,
      );
      onNotify('Arquivo substituído com sucesso.', true);
    } else if (editing) {
      syncedDocId = editing.id;
      onUpdateState(
        (prev) => ({
          ...prev,
          d: prev.d.map((d) =>
            d.id === editing.id
              ? {
                  ...d,
                  nome: fileName,
                  aid,
                  url,
                  tam,
                  tp: dTypeId,
                  dir: dDir,
                  ref: dRef.trim(),
                  desc: dDesc.trim(),
                  venc: cat === 'guia' ? dVenc : undefined,
                  valor: cat === 'guia' ? Number(dValor || 0) : undefined,
                  gst: cat === 'guia' ? (dPaid ? 'g' : 'p') : undefined,
                  vis: dVisibilidade === 'compartilhado',
                  visibilidade: dVisibilidade,
                  conferencia: dVisibilidade === 'aguardando_aprovacao' ? 'pendente_conferencia' : d.conferencia || 'conferido',
                  atualizadoPor: actorName,
                  atualizadoEm: today,
                }
              : d,
          ),
        }),
        `Editou metadados de ${fileName} (${client.nome})`,
      );
      onNotify('Documento atualizado.', true);
    } else {
      syncedDocId = uid();
      const novo: DocumentItem = {
        id: syncedDocId,
        cli: client.id,
        nome: fileName,
        aid,
        url,
        tam,
        cat,
        tp: dTypeId,
        dir: dDir,
        ref: dRef.trim(),
        desc: dDesc.trim(),
        ...(cat === 'guia'
          ? {
              venc: dVenc,
              valor: Number(dValor || 0),
              gst: dPaid ? ('g' as const) : ('p' as const),
            }
          : {}),
        vis: dVisibilidade === 'compartilhado',
        visibilidade: dVisibilidade,
        conferencia: dVisibilidade === 'aguardando_aprovacao' ? 'pendente_conferencia' : 'conferido',
        origem: dDir === 'r' ? 'cliente' : 'escritorio',
        cadastradoPor: actorName,
        atualizadoPor: actorName,
        atualizadoEm: today,
        data: today,
      };
      onUpdateState(
        (prev) => ({ ...prev, d: [...prev.d, novo] }),
        `Adicionou ${cat === 'guia' ? 'guia' : 'documento'} "${fileName}" para ${client.nome}`,
      );
      onNotify(cat === 'guia' ? 'Guia adicionada.' : 'Documento adicionado.', true);
    }

    if (dFile && syncedDocId && onSyncFileToClientDrive) {
      const targetDocId = syncedDocId;
      void onSyncFileToClientDrive({
        clientId: client.id,
        filename: fileName,
        blob: dFile,
        description: dDesc.trim() || `${cat === 'guia' ? 'Guia' : 'Documento'} — ${client.nome}`,
        onSynced: (driveFile) => {
          onUpdateState((prev) => ({
            ...prev,
            d: prev.d.map((d) =>
              d.id === targetDocId
                ? { ...d, driveFileId: driveFile.id, driveWebViewLink: driveFile.webViewLink }
                : d,
            ),
          }));
        },
      });
    }

    setDocModal({ open: false, cat: 'doc' });
  };

  const handleSaveType = (e: FormEvent) => {
    e.preventDefault();
    const nome = tNome.trim();
    if (!nome) {
      onNotify('Informe o nome do tipo.');
      return;
    }

    const editing = typeModal.editing;
    if (editing) {
      onUpdateState(
        (prev) => ({
          ...prev,
          tp: prev.tp.map((t) =>
            t.id === editing.id
              ? { ...t, nome, multi: tMulti, rl: tRl.trim() || 'Data', rt: tRt }
              : t,
          ),
        }),
        `Atualizou tipo "${nome}"`,
      );
      onNotify('Tipo atualizado.', true);
    } else {
      const novo: DocumentType = {
        id: uid(),
        nome,
        cat: typeModal.cat,
        multi: tMulti,
        rl: typeModal.cat === 'doc' ? tRl.trim() || 'Data do documento' : undefined,
        rt: typeModal.cat === 'doc' ? tRt : undefined,
      };
      onUpdateState(
        (prev) => ({ ...prev, tp: [...prev.tp, novo] }),
        `Criou tipo "${nome}"`,
      );
      onNotify('Tipo criado.', true);
    }
    setTypeModal({ open: false, cat: 'doc' });
  };

  const handleRestoreDefaultTypes = () => {
    onUpdateState((prev) => {
      const missing = DEFAULT_DOCUMENT_TYPES.filter(
        (dt) => !prev.tp.some((existing) => existing.id === dt.id),
      ).map((dt) => ({ ...dt }));
      return { ...prev, tp: [...prev.tp, ...missing] };
    }, 'Restaurou tipos padrão de documentos');
    onNotify('Tipos padrão restaurados.', true);
  };

  const handleToggleGuidePaid = (guide: DocumentItem) => {
    const nextStatus = guide.gst === 'g' ? 'p' : 'g';
    onUpdateState(
      (prev) => ({
        ...prev,
        d: prev.d.map((d) => (d.id === guide.id ? { ...d, gst: nextStatus } : d)),
      }),
      `Marcou guia ${guide.nome} como ${nextStatus === 'g' ? 'paga' : 'pendente'}`,
    );
    onNotify(nextStatus === 'g' ? 'Guia marcada como paga.' : 'Guia reaberta como pendente.', true);
  };

  const handleDeleteDoc = (doc: DocumentItem) => {
    setDeleteTarget({
      label: `Deseja excluir "${doc.nome}" da Área do cliente?`,
      onConfirm: async () => {
        await deleteStoredBlob(doc.aid);
        onUpdateState(
          (prev) => ({
            ...prev,
            d: prev.d.filter((item) => item.id !== doc.id),
          }),
          `Excluiu arquivo ${doc.nome} de ${client.nome}`,
        );
        setDeleteTarget(null);
        onNotify('Arquivo excluído.', true);
      },
    });
  };

  const handleDownloadDoc = async (doc: DocumentItem) => {
    try {
      const result = await downloadDocumentWithRecovery(isolatedClientState, {
        name: doc.nome,
        url: doc.url,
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

  const handleQuickUploadFiles = async (files: FileList) => {
    const uploaded: DocumentItem[] = [];
    const pairs: Array<{ docId: string; file: File }> = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const aid = uid();
      const docId = uid();
      const stored = await storeUploadedBlob(aid, f);
      uploaded.push({
        id: docId,
        cli: client.id,
        nome: f.name,
        aid,
        url: stored.url,
        tam: stored.sizeBytes,
        cat: 'doc',
        tp: 'outros',
        dir: 'r',
        data: today,
        vis: true,
      });
      pairs.push({ docId, file: f });
    }
    onUpdateState(
      (prev) => ({ ...prev, d: [...prev.d, ...uploaded] }),
      `Enviou ${uploaded.length} arquivo(s) para ${client.nome}`,
    );
    if (onSyncFileToClientDrive) {
      for (const pair of pairs) {
        void onSyncFileToClientDrive({
          clientId: client.id,
          filename: pair.file.name,
          blob: pair.file,
          description: `Envio rápido — ${client.nome}`,
          onSynced: (driveFile) => {
            onUpdateState((prev) => ({
              ...prev,
              d: prev.d.map((d) =>
                d.id === pair.docId
                  ? { ...d, driveFileId: driveFile.id, driveWebViewLink: driveFile.webViewLink }
                  : d,
              ),
            }));
          },
        });
      }
    }
    onNotify(`${uploaded.length} arquivo(s) enviado(s) com sucesso.`, true);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      await handleQuickUploadFiles(e.dataTransfer.files);
    }
  };

  const handleArchivePendingUpload = async (up: ClientUploadItem) => {
    const archivedDocId = uid();
    onUpdateState(
      (prev) => ({
        ...prev,
        d: [
          ...prev.d,
          {
            id: archivedDocId,
            cli: up.cli,
            nome: up.n,
            aid: up.aid,
            url: up.u,
            tam: up.t,
            cat: 'doc',
            tp: up.tp || 'outros',
            dir: 'r',
            data: up.dt,
            vis: true,
            visibilidade: 'compartilhado',
            conferencia: 'conferido',
            origem: 'cliente',
            cadastradoPor: up.enviadoPor || client.nome,
            conferidoPor: actorName,
            conferidoEm: today,
            atualizadoPor: actorName,
            atualizadoEm: today,
            ...(up.driveFileId ? { driveFileId: up.driveFileId, driveWebViewLink: up.driveWebViewLink } : {}),
          },
        ],
        clientUploads: prev.clientUploads.filter((x) => x.id !== up.id),
      }),
      `Conferiu e arquivou envio do cliente (${up.n})`,
    );
    if (onSyncFileToClientDrive && !up.driveFileId) {
      try {
        const resolved = await resolveStoredBlobUrl(up.aid, up.u);
        if (!resolved) return;
        const res = await fetch(resolved);
        const blob = await res.blob();
        void onSyncFileToClientDrive({
          clientId: up.cli,
          filename: up.n,
          blob,
          description: `Envio do portal arquivado — ${client.nome}`,
          onSynced: (driveFile) => {
            onUpdateState((prev) => ({
              ...prev,
              d: prev.d.map((d) =>
                d.id === archivedDocId
                  ? { ...d, driveFileId: driveFile.id, driveWebViewLink: driveFile.webViewLink }
                  : d,
              ),
            }));
          },
        });
      } catch {
        // Skip background Drive sync if local blob unavailable
      }
    }
    onNotify('Arquivo arquivado em Documentos.', true);
  };

  // Guides summary
  const allGuidesClient = clientDocsAll.filter((d) => getDocCategory(d) === 'guia');
  const pendingGuides = allGuidesClient.filter((g) => g.gst !== 'g');
  const overdueGuides = pendingGuides.filter((g) => g.venc && g.venc < today);
  const paidGuides = allGuidesClient.filter((g) => g.gst === 'g');

  const gQLower = gSearch.trim().toLowerCase();
  const filteredGuides = guides.filter((g) => {
    if (gTypeFilter && g.tp !== gTypeFilter) return false;
    if (gStatusFilter === 'paga' && g.gst !== 'g') return false;
    if (gStatusFilter === 'vencida' && (g.gst === 'g' || !g.venc || g.venc >= today)) return false;
    if (gStatusFilter === 'pendente' && (g.gst === 'g' || (g.venc && g.venc < today))) return false;
    if (gQLower) {
      const hay = `${g.nome} ${g.desc || ''} ${g.ref || ''}`.toLowerCase();
      if (!hay.includes(gQLower)) return false;
    }
    return true;
  });

  // All files filtered
  const allQLower = allSearch.trim().toLowerCase();
  const filteredAllDocs = docsMatchingDir.filter((d) => {
    if (allTypeFilter && (d.tp || '') !== allTypeFilter) return false;
    if (allCatFilter && getDocCategory(d) !== allCatFilter) return false;
    if (allFmtFilter) {
      const kind = getFileKind(d.nome);
      if (allFmtFilter === 'pdf' && kind !== 'pdf') return false;
      if (allFmtFilter === 'img' && kind !== 'img') return false;
      if (allFmtFilter === 'other' && (kind === 'pdf' || kind === 'img')) return false;
    }
    if (allQLower) {
      const hay = `${d.nome} ${d.desc || ''} ${d.ref || ''}`.toLowerCase();
      if (!hay.includes(allQLower)) return false;
    }
    return true;
  });

  const totalBytes = clientDocsAll.reduce((acc, d) => acc + (d.tam || 0), 0);

  const chargeMissingWa = buildWhatsAppUrl(
    client.tel,
    `Olá ${client.nome}, estamos atualizando seu dossiê contábil. Ainda precisamos dos seguintes documentos: ${missingTypes.map((t) => t.nome).join(', ')}. Você pode enviar por aqui ou pelo Portal do Cliente.`,
  );

  const selectedModalDocType = state.tp.find((t) => t.id === dTypeId);

  const renderDirFilterPills = () => (
    <div className="inline-flex flex-wrap rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
      {(
        [
          ['', `Todos (${countAll})`],
          ['r', `Recebidos (${countReceived})`],
          ['e', `Enviados (${countSent})`],
        ] as const
      ).map(([val, label]) => (
        <button
          key={val || 'all'}
          type="button"
          onClick={() => setDirFilter(val)}
          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
            dirFilter === val
              ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
              : 'text-[#4B5A73] dark:text-[#B3BFD3]'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );

  const clientPortalPerms: PortalPermissions = {
    ...DEFAULT_PERMISSIONS,
    ...(client.pt?.p || state.config.padrao),
  };
  const clientIssuedRecCount = (state.clientIssuedReceipts || []).filter(
    (r) => r.cli === client.id,
  ).length;
  const clientIssuedOrcCount = (state.quotes || []).filter(
    (q) => q.issuerClientId === client.id,
  ).length;
  const clientRadarEnabled = isClientRadarEnabled(client);
  const clientRadarMode =
    client.radarConfig?.curationMode ||
    ((client.radarConfig?.selectedUrls || []).length > 0 ? 'manual' : 'nicho');
  const clientRadarTargetNiches = resolveClientTargetNiches(client, state.config.radarNiches);
  const clientRadarSelectedCount = resolveClientVisibleRadarItems(
    client,
    DEFAULT_RADAR_CURATION_CATALOG,
    state.radarNicheTagsByUrl,
    state.config.radarNiches,
  ).length;

  const companyCustomersCount = resolveCompanyCustomersForCompany(state, client.id).length;

  const handleToggleClientPortalFeature = (
    key:
      | 'emitRec'
      | 'emitOrc'
      | 'entradaSaida'
      | 'contasPagar'
      | 'contasReceber'
      | 'clientes'
      | 'fornecedores'
      | 'radar'
      | 'assinaturaManualUsuarios',
    checked: boolean,
  ) => {
    if (key === 'assinaturaManualUsuarios' && !isRealMaster) {
      onNotify(
        'Somente o Auditor Master pode autorizar ou revogar o uso da assinatura manual individual para a empresa e seus usuários.',
      );
      return;
    }
    const labelMap: Record<typeof key, string> = {
      emitRec: 'emissão de recibos',
      emitOrc: 'emissão de orçamentos',
      entradaSaida: 'Fluxo de Caixa',
      contasPagar: 'Contas a Pagar',
      contasReceber: 'Contas a Receber',
      clientes: 'Clientes da empresa',
      fornecedores: 'Fornecedores',
      radar: 'RADAR (notícias selecionadas)',
      assinaturaManualUsuarios: 'assinatura manual individual dos usuários',
    };
    const label = labelMap[key];
    const auditMessage =
      key === 'assinaturaManualUsuarios'
        ? buildUserManualSignatureAuditMessage({
            action: checked ? 'company_authorized' : 'company_revoked',
            companyName: client.nome,
          })
        : `${checked ? 'Atribuiu' : 'Removeu'} permissão de ${label} para ${client.nome}`;
    onUpdateState(
      (prev) => ({
        ...prev,
        c: prev.c.map((c) => {
          if (c.id !== client.id) return c;
          const basePerms: PortalPermissions = {
            ...DEFAULT_PERMISSIONS,
            ...(c.pt?.p || prev.config.padrao),
          };
          const nextPerms: PortalPermissions = { ...basePerms, [key]: checked };
          const existingGranular = c.pt?.granular;
          const nextGranular = existingGranular
            ? {
                ...existingGranular,
                modules: {
                  ...existingGranular.modules,
                  ...(key === 'emitRec' || key === 'emitOrc'
                    ? { emissoes: Boolean(nextPerms.emitRec || nextPerms.emitOrc) }
                    : {}),
                  ...(key === 'entradaSaida' ? { entradas_saidas: checked } : {}),
                  ...(key === 'contasPagar' ? { contas_pagar: checked } : {}),
                  ...(key === 'contasReceber' ? { contas_receber: checked } : {}),
                  ...(key === 'clientes' ? { clientes: checked } : {}),
                  ...(key === 'fornecedores' ? { fornecedores: checked } : {}),
                },
                actions: checked
                  ? {
                      ...existingGranular.actions,
                      visualizar: true,
                      cadastrar: true,
                      editar: true,
                    }
                  : existingGranular.actions,
              }
            : undefined;
          return {
            ...c,
            ...(key === 'radar'
              ? {
                  radarConfig: {
                    ...(c.radarConfig || {}),
                    enabled: checked,
                    curationMode: c.radarConfig?.curationMode || 'nicho',
                    preferredNiches: resolveClientTargetNiches(c),
                    selectedUrls: c.radarConfig?.selectedUrls || [],
                    selectedItems: c.radarConfig?.selectedItems || [],
                    excludedUrls: c.radarConfig?.excludedUrls || [],
                    updatedAt: new Date().toISOString(),
                  },
                }
              : {}),
            pt: {
              on: c.pt?.on ?? true,
              token: c.pt?.token || ensurePortalToken(),
              p: nextPerms,
              ...(nextGranular ? { granular: nextGranular } : {}),
            },
          };
        }),
      }),
      auditMessage,
    );
    onNotify(
      key === 'assinaturaManualUsuarios'
        ? checked
          ? `Assinatura manual individual autorizada para ${client.nome} e todos os seus usuários vinculados.`
          : `Assinatura manual individual revogada para ${client.nome} e seus usuários vinculados.`
        : checked
          ? `Permissão de ${label} atribuída exclusivamente para ${client.nome}.`
          : `Permissão de ${label} removida de ${client.nome}.`,
      true,
    );
  };

  const companyReceivablesCount = (isolatedClientState.clientFinancialBills || []).filter(
    (b) => b.cli === client.id && b.tipo === 'receber' && !b.canceladoEm,
  ).length;
  const companyPayablesCount = (isolatedClientState.clientFinancialBills || []).filter(
    (b) => b.cli === client.id && b.tipo === 'pagar' && !b.canceladoEm,
  ).length;

  const areaModules: Array<{
    id: ClientAreaSubView;
    label: string;
    subtitle: string;
    icon: typeof FileText;
  }> = [
    {
      id: 'painel_financeiro',
      label: 'Painel Financeiro',
      subtitle: '12 indicadores · Previsto × Realizado',
      icon: Wallet,
    },
    {
      id: 'contas_receber',
      label: 'Contas a Receber',
      subtitle: `${companyReceivablesCount} título(s) da empresa`,
      icon: ArrowUpCircle,
    },
    {
      id: 'contas_pagar',
      label: 'Contas a Pagar',
      subtitle: `${companyPayablesCount} obrigação(ões) da empresa`,
      icon: ArrowDownCircle,
    },
    {
      id: 'escrituracao',
      label: 'Fluxo de Caixa',
      subtitle: `${(isolatedClientState.bookkeepingEntries || []).length} movimentação(ões)`,
      icon: ArrowLeftRight,
    },
    {
      id: 'clientes',
      label: 'Clientes',
      subtitle: `${companyCustomersCount} cadastrado(s) · ${
        (clientPortalPerms.clientes ?? true) ? 'Liberado no Portal' : 'Somente escritório'
      }`,
      icon: Users,
    },
    {
      id: 'fornecedores',
      label: 'Fornecedores',
      subtitle: `${(isolatedClientState.suppliers || []).length} cadastrado(s) · ${
        clientPortalPerms.fornecedores ? 'Liberado no Portal' : 'Somente escritório'
      }`,
      icon: Truck,
    },
    {
      id: 'relatorios_fin',
      label: 'Relatórios Financeiros',
      subtitle: 'Demonstrativos e PDF exclusivo',
      icon: BarChart3,
    },
    {
      id: 'docs',
      label: 'Documentos',
      subtitle: companyDocsAll.length
        ? `${companyDocsAll.length} arquivo(s) anexo(s)`
        : 'Somente com anexo',
      icon: FileText,
    },
    {
      id: 'guias',
      label: 'Guias de pagamento',
      subtitle: allGuidesClient.length
        ? `${pendingGuides.length} pend. · ${allGuidesClient.length} total`
        : 'Nenhuma guia ainda',
      icon: ReceiptText,
    },
    {
      id: 'planos_contratos',
      label: 'Planos e Contratos',
      subtitle: `${(isolatedClientState.m || []).length} contrato(s) vinculado(s)`,
      icon: FileSignature,
    },
    {
      id: 'espelho',
      label: 'Raio-X da Empresa',
      subtitle: 'Visão 360°, balanço e pendências',
      icon: Eye,
    },
    {
      id: 'emissoes',
      label: 'Recibos & Orçamentos',
      subtitle: `${clientIssuedRecCount} rec. · ${clientIssuedOrcCount + getClientAreaOfficeQuotes(state.quotes, client.id).length} orç.`,
      icon: FileSpreadsheet,
    },
    {
      id: 'experiencia',
      label: 'RADAR',
      subtitle: !clientRadarEnabled
        ? 'Permissão desativada'
        : clientRadarMode === 'manual'
          ? `${clientRadarSelectedCount} notícia(s) selecionada(s)`
          : `Setor: ${clientRadarTargetNiches
              .map((n) => getRadarNicheShortLabel(n, state.config.radarNiches))
              .join(', ')}`,
      icon: Newspaper,
    },
    {
      id: 'tutoriais',
      label: 'Central de Ajuda',
      subtitle: `${resolveVisibleClientTutorials({ client, defaultPerms: state.config.padrao }).tutorials.length} tutorial(is) liberado(s) no portal`,
      icon: BookOpen,
    },
    {
      id: 'todos',
      label: 'Todos os arquivos',
      subtitle: `${countAll} registro(s)`,
      icon: FolderOpen,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Row 1: Unified Executive Company Selection & Portal Controls */}
      <div className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden shadow-[0_12px_28px_-20px_rgba(6,17,36,0.35)]">
        <div className="apex-hero-executive border-0 border-b border-[#D8E6E8] dark:border-[#223854] rounded-none p-4 sm:p-5 text-slate-900 dark:text-slate-100">
          <div className="flex flex-col gap-3.5 2xl:flex-row 2xl:items-center 2xl:justify-between">
            <div className="flex items-center gap-3 min-w-0 flex-1 max-w-xl 2xl:min-w-[360px]">
              <BrandLogo
                brand={client.brand}
                companyName={client.nome}
                showText={false}
                className="h-12 w-12 shrink-0"
              />
              <div className="min-w-0 flex-1">
                {isCompanyRestricted ? (
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] dark:text-[#5EEAD4]">
                      Área Exclusiva da Empresa
                    </div>
                    <div
                      data-testid="client-area-locked-company-name"
                      className="mt-0.5 text-base font-extrabold text-[#0F172A] dark:text-white truncate"
                    >
                      {client.nome}
                    </div>
                  </div>
                ) : (
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#0F766E] dark:text-[#5EEAD4]">
                    Empresa / Cliente em Gestão
                    <select
                      aria-label="Selecionar empresa na Área do Cliente"
                      data-testid="client-area-company-select"
                      value={client.id}
                      onChange={(e) => onSelectClient(e.target.value)}
                      className="mt-1 block w-full rounded-xl border border-[#CBD5E1] dark:border-white/18 bg-white dark:bg-[#0A1E3E] px-3 py-2 text-sm font-extrabold text-[#0F172A] dark:text-white focus:border-[#0D9488] dark:focus:border-[#2DD4BF]"
                    >
                      {state.c.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nome}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[#475569] dark:text-[#C2D4EC]">
                  {formatSloganText(client.brand?.slogan, client.brand?.sloganCase) && (
                    <span className="font-bold text-[#0F766E] dark:text-[#F5D67B]">
                      {formatSloganText(client.brand?.slogan, client.brand?.sloganCase)}
                    </span>
                  )}
                  <span className="font-mono-num">{client.doc || 'Sem CNPJ/CPF'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{client.tel || client.email || 'Sem contato'}</span>
                </div>
              </div>
            </div>

            {!isCompanyRestricted && (
            <div className="flex flex-wrap items-center gap-2 2xl:justify-end">
              <button
                type="button"
                data-testid="area-quick-new-customer-btn"
                onClick={() => {
                  setSubTab('clientes');
                  setOpenNewCustomerSignal((n) => n + 1);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A1D3D] dark:bg-[#D4A437] px-3.5 py-1.5 text-xs font-extrabold text-white dark:text-[#0B1424] hover:brightness-110 transition cursor-pointer whitespace-nowrap shadow-xs"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Novo cliente
              </button>
              {onOpenAccounting && (
                <button
                  type="button"
                  onClick={() => onOpenAccounting('escrituracao')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] dark:border-white/18 bg-white dark:bg-white/10 px-3 py-1.5 text-xs font-bold text-[#0F172A] dark:text-white hover:border-[#0D9488] hover:bg-[#F0FDFA] dark:hover:bg-white/15 transition cursor-pointer whitespace-nowrap shadow-xs"
                >
                  Escrituração Diária
                </button>
              )}
              {onOpenPessoal && (
                <button
                  type="button"
                  onClick={onOpenPessoal}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] dark:border-white/18 bg-white dark:bg-white/10 px-3 py-1.5 text-xs font-bold text-[#0F172A] dark:text-white hover:border-[#0D9488] hover:bg-[#F0FDFA] dark:hover:bg-white/15 transition cursor-pointer whitespace-nowrap shadow-xs"
                >
                  Pessoal / Folha
                </button>
              )}
              {onOpenClientDriveModal && (
                <button
                  type="button"
                  onClick={() => onOpenClientDriveModal(client.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap transition shadow-xs ${
                    client.driveFolder
                      ? 'border-[#86EFAC] dark:border-[#34D399]/45 bg-[#ECFDF5] dark:bg-[#0E7A54]/30 text-[#065F46] dark:text-[#86EFAC] hover:bg-[#D1FAE5] dark:hover:brightness-110'
                      : 'border-[#CBD5E1] dark:border-white/18 bg-white dark:bg-white/10 text-[#0F172A] dark:text-white hover:border-[#0D9488] hover:bg-[#F0FDFA] dark:hover:bg-white/15'
                  }`}
                >
                  <HardDrive className="h-3.5 w-3.5" />
                  {client.driveFolder
                    ? `Drive: ${client.driveFolder.folderName}${hasDriveToken ? '' : ' (reconectar)'}`
                    : 'Vincular Google Drive'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setBrandModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] dark:border-white/18 bg-white dark:bg-white/10 px-3 py-1.5 text-xs font-bold text-[#0F172A] dark:text-white hover:border-[#0D9488] hover:bg-[#F0FDFA] dark:hover:bg-white/15 transition cursor-pointer whitespace-nowrap shadow-xs"
              >
                <ImageIcon className="h-3.5 w-3.5 text-[#0D9488] dark:text-[#E8C15A]" />
                Logo e slogan da empresa
              </button>
              {client.st !== 'inativo' && !client.isSelfOffice && (
                <button
                  type="button"
                  data-testid="btn-copy-client-user-reg-link"
                  onClick={async () => {
                    const token = ensurePortalToken(
                      getClientPortalToken(client, state.portalRequests),
                    );
                    if (client.pt && !client.pt.token) {
                      onUpdateState((prev) => ({
                        ...prev,
                        c: prev.c.map((c) =>
                          c.id === client.id && c.pt
                            ? { ...c, pt: { ...c.pt, token } }
                            : c,
                        ),
                      }));
                    }
                    const url = buildCompanyUserRegistrationLink(
                      window.location.origin,
                      client.id,
                      token,
                    );
                    try {
                      await navigator.clipboard.writeText(url);
                      onNotify(
                        `Link para ${client.nome} cadastrar usuários externos copiado (liberação pelo Auditor Master).`,
                        true,
                      );
                    } catch {
                      onNotify(`Link pronto: ${url}`, true);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] dark:border-white/18 bg-white dark:bg-white/10 text-[#0F172A] dark:text-white hover:border-[#0D9488] hover:bg-[#F0FDFA] dark:hover:bg-white/15 px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap shadow-xs transition"
                >
                  <UserPlus className="h-3.5 w-3.5 text-[#0D9488] dark:text-[#2DD4BF]" />
                  Link cadastro de usuário
                </button>
              )}
              {client.st !== 'inativo' && client.pt?.on ? (
                <button
                  type="button"
                  onClick={async () => {
                    const token = ensurePortalToken(
                      getClientPortalToken(client, state.portalRequests),
                    );
                    if (!client.pt?.token) {
                      onUpdateState((prev) => ({
                        ...prev,
                        c: prev.c.map((c) =>
                          c.id === client.id && c.pt
                            ? { ...c, pt: { ...c.pt, token } }
                            : c,
                        ),
                      }));
                    }
                    const url = buildClientPortalLink(window.location.origin, client.id, token);
                    try {
                      await navigator.clipboard.writeText(url);
                      onNotify(`Link do portal de ${client.nome} copiado.`, true);
                    } catch {
                      onNotify(`Link pronto: ${url}`, true);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#86EFAC] dark:border-[#34D399]/45 bg-[#ECFDF5] dark:bg-[#0E7A54]/30 text-[#065F46] dark:text-[#86EFAC] px-3 py-1.5 text-xs font-bold hover:bg-[#D1FAE5] dark:hover:brightness-110 cursor-pointer whitespace-nowrap shadow-xs"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Copiar link do portal
                </button>
              ) : (
                <span className="text-[11px] font-bold text-[#9A5B04] dark:text-[#F5D67B] whitespace-nowrap">
                  Portal pendente de liberação do Auditor Master
                </span>
              )}
              {signingUser && (
                <button
                  type="button"
                  data-testid="area-own-signature-btn"
                  onClick={() => setOwnSignatureModalOpen(true)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap shadow-xs ${
                    signingUser.assinaturaManualUrl
                      ? 'border-[#86EFAC] dark:border-[#34D399]/45 bg-[#ECFDF5] dark:bg-[#0E7A54]/30 text-[#065F46] dark:text-[#86EFAC] hover:bg-[#D1FAE5]'
                      : 'border-[#CBD5E1] dark:border-white/18 bg-white dark:bg-white/10 text-[#0F172A] dark:text-white hover:border-[#0D9488] hover:bg-[#F0FDFA] dark:hover:bg-white/15'
                  }`}
                >
                  <PenTool className="h-3.5 w-3.5" />
                  {signingUser.assinaturaManualUrl ? 'Minha assinatura (ativa)' : 'Minha assinatura manual'}
                </button>
              )}
            </div>
            )}
            {isCompanyRestricted && signingUser && (
              <div className="flex flex-wrap items-center gap-2 2xl:justify-end">
                <button
                  type="button"
                  data-testid="area-own-signature-btn"
                  onClick={() => setOwnSignatureModalOpen(true)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap shadow-xs ${
                    isUserManualSignatureAuthorizedForCompany({
                      company: client,
                      isInternalOfficeUser,
                    })
                      ? signingUser.assinaturaManualUrl
                        ? 'border-[#86EFAC] dark:border-[#34D399]/45 bg-[#ECFDF5] dark:bg-[#0E7A54]/30 text-[#065F46] dark:text-[#86EFAC] hover:bg-[#D1FAE5]'
                        : 'border-[#0D9488]/40 bg-white dark:bg-white/10 text-[#0F172A] dark:text-white hover:bg-[#F0FDFA]'
                      : 'border-[#CBD5E1] dark:border-white/18 bg-slate-50 dark:bg-white/5 text-[#64748B] dark:text-slate-400'
                  }`}
                >
                  <PenTool className="h-3.5 w-3.5" />
                  {isUserManualSignatureAuthorizedForCompany({
                    company: client,
                    isInternalOfficeUser,
                  })
                    ? signingUser.assinaturaManualUrl
                      ? 'Minha assinatura (ativa)'
                      : 'Minha assinatura manual'
                    : 'Assinatura manual (aguardando Master)'}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="p-4 space-y-4">
          {/* Compact Company Snapshot Strip */}
          <div
            data-testid="client-area-admin-summary"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3 pb-3 border-b border-[#E3EAF4] dark:border-[#1B3050]"
          >
            <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529] px-3 py-2.5">
              <div className="text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                Dossiê Documental
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <span className="font-mono-num text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  {companyDocsAll.length}
                </span>
                <span className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num truncate">
                  {missingTypes.length > 0 ? `${missingTypes.length} faltante(s)` : 'Completo'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529] px-3 py-2.5">
              <div className="text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                Guias Fiscais
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <span
                  className={`font-mono-num text-base font-extrabold ${
                    overdueGuides.length > 0
                      ? 'text-[#B9382C] dark:text-[#F07B6E]'
                      : 'text-[#0A1D3B] dark:text-[#F1F5FB]'
                  }`}
                >
                  {pendingGuides.length} pend.
                </span>
                <span className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num truncate">
                  {overdueGuides.length > 0
                    ? `${overdueGuides.length} vencida(s)`
                    : `${paidGuides.length} paga(s)`}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529] px-3 py-2.5">
              <div className="text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                Envios do Portal
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <span
                  className={`font-mono-num text-base font-extrabold ${
                    pendingUploads.length > 0
                      ? 'text-[#9A5B04] dark:text-[#FCD34D]'
                      : 'text-[#0E7A54] dark:text-[#34D399]'
                  }`}
                >
                  {pendingUploads.length}
                </span>
                <span className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] truncate">
                  {pendingUploads.length > 0 ? 'Aguardando conferência' : 'Tudo conferido'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529] px-3 py-2.5">
              <div className="text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                Acesso ao Portal
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <span
                  className={`text-sm font-extrabold ${
                    client.st !== 'inativo' && client.pt?.on
                      ? 'text-[#0E7A54] dark:text-[#34D399]'
                      : 'text-[#9A5B04] dark:text-[#FCD34D]'
                  }`}
                >
                  {client.st === 'inativo'
                    ? 'Inativo'
                    : client.pt?.on
                      ? 'Liberado'
                      : 'Pendente'}
                </span>
                <span className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num truncate">
                  {formatFileSize(totalBytes)}
                </span>
              </div>
            </div>
          </div>

          {/* Row 1.5: Client self-issuance assignment controls (office staff only) */}
          {!isCompanyRestricted && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className="font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                Autonomia no Portal:
              </span>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(clientPortalPerms.emitRec)}
                  onChange={(e) => handleToggleClientPortalFeature('emitRec', e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0A1D3B] dark:accent-[#E5BD59] cursor-pointer"
                />
                <span>Emitir recibos</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(clientPortalPerms.emitOrc)}
                  onChange={(e) => handleToggleClientPortalFeature('emitOrc', e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0A1D3B] dark:accent-[#E5BD59] cursor-pointer"
                />
                <span>Emitir orçamentos</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(clientPortalPerms.entradaSaida)}
                  onChange={(e) => handleToggleClientPortalFeature('entradaSaida', e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0A1D3B] dark:accent-[#E5BD59] cursor-pointer"
                />
                <span>Fluxo de Caixa</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(clientPortalPerms.contasPagar)}
                  onChange={(e) => handleToggleClientPortalFeature('contasPagar', e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0A1D3B] dark:accent-[#E5BD59] cursor-pointer"
                />
                <span>Contas a Pagar</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(clientPortalPerms.contasReceber)}
                  onChange={(e) => handleToggleClientPortalFeature('contasReceber', e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0A1D3B] dark:accent-[#E5BD59] cursor-pointer"
                />
                <span>Contas a Receber</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid="autonomy-clientes-checkbox"
                  checked={Boolean(clientPortalPerms.clientes ?? true)}
                  onChange={(e) => handleToggleClientPortalFeature('clientes', e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0A1D3B] dark:accent-[#E5BD59] cursor-pointer"
                />
                <span>Clientes</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid="autonomy-fornecedores-checkbox"
                  checked={Boolean(clientPortalPerms.fornecedores)}
                  onChange={(e) => handleToggleClientPortalFeature('fornecedores', e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0A1D3B] dark:accent-[#E5BD59] cursor-pointer"
                />
                <span>Fornecedores</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid="autonomy-radar-checkbox"
                  checked={clientRadarEnabled}
                  onChange={(e) => handleToggleClientPortalFeature('radar', e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0A1D3B] dark:accent-[#E5BD59] cursor-pointer"
                />
                <span>RADAR</span>
              </label>
              <label
                title={
                  isRealMaster
                    ? 'Autoriza a empresa e todos os usuários vinculados a cadastrarem e aplicarem suas assinaturas manuais individuais em documentos'
                    : 'Somente o Auditor Master pode autorizar assinatura manual individual para esta empresa'
                }
                className={`inline-flex items-center gap-1.5 font-semibold select-none ${
                  isRealMaster
                    ? 'text-[#0A1D3B] dark:text-[#F5D67B] cursor-pointer'
                    : 'text-[#64748B] dark:text-slate-500 cursor-not-allowed opacity-75'
                }`}
              >
                <input
                  type="checkbox"
                  data-testid="autonomy-user-manual-signature-checkbox"
                  disabled={!isRealMaster}
                  checked={Boolean(clientPortalPerms.assinaturaManualUsuarios)}
                  onChange={(e) =>
                    handleToggleClientPortalFeature('assinaturaManualUsuarios', e.target.checked)
                  }
                  className="h-4 w-4 rounded accent-[#0A1D3B] dark:accent-[#E5BD59] cursor-pointer disabled:cursor-not-allowed"
                />
                <span>Assinatura manual dos usuários</span>
              </label>
            </div>

            {onOpenClientSimulator && (
              <button
                type="button"
                onClick={() => onOpenClientSimulator(client.id)}
                className="inline-flex items-center gap-1.5 rounded-xl apex-btn-gold px-3.5 py-1.5 text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Abrir visão do cliente
              </button>
            )}
          </div>
          )}

          {/* Row 2: Unified Architectural Module Navigation */}
          <div
            role="tablist"
            aria-label="Módulos da Área do Cliente"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-3 border-t border-[#E3EAF4] dark:border-[#1B3050]"
          >
            {areaModules.map((mod) => {
              const Icon = mod.icon;
              const isActive = subTab === mod.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setSubTab(mod.id)}
                  className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                    isActive
                      ? 'border-[#D4A437]/55 bg-gradient-to-r from-[#0A1D3D] to-[#14366B] text-white shadow-sm'
                      : 'border-[#DCE5F2] dark:border-[#1B3050] bg-[#F6F9FD] dark:bg-[#0A162B] text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437]'
                  }`}
                >
                <Icon
                  className={`h-4 w-4 mt-0.5 shrink-0 ${
                    isActive
                      ? 'text-[#D4A437]'
                      : 'text-[#8C6A12] dark:text-[#D4A437]'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-xs font-extrabold truncate">{mod.label}</div>
                  <div
                    className={`text-[11px] font-mono-num truncate ${
                      isActive
                        ? 'text-white/80 dark:text-[#B3BFD3]'
                        : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                    }`}
                  >
                    {mod.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
          </div>
        </div>
      </div>

      {/* Pending client uploads banner */}
      {subTab !== 'espelho' && pendingUploads.length > 0 && (
        <section className="rounded-xl border border-[#C9A23A]/50 bg-white dark:bg-[#111F36] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[#8C6A12] dark:text-[#D4A437]">
              Envios recebidos do cliente · Aguardando conferência ({pendingUploads.length})
            </h3>
            <span className="text-[11px] font-bold text-[#9A5B04] dark:text-[#FCD34D]">
              Integração automática Portal → Escritório
            </span>
          </div>
          <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
            {pendingUploads.map((up) => (
              <div key={up.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <div>
                  <span className="font-bold">{up.n}</span>
                  <span className="ml-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                    {state.tp.find((t) => t.id === up.tp)?.nome || 'Outros'} · {formatDate(up.dt)} · Aguardando conferência
                  </span>
                </div>
                <div className="flex items-center gap-2">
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
                    className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                  >
                    Visualizar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleArchivePendingUpload(up)}
                    className="rounded-lg bg-[#0E7A4F] text-white px-2.5 py-1 text-xs font-bold cursor-pointer"
                  >
                    Conferir e arquivar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {subTab === 'planos_contratos' && (
        <ClientPlansAndContractsPanel
          client={client}
          state={state}
          mode="admin"
          actorName={actorName}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'espelho' && (
        <ClientMirrorTab
          state={isolatedClientState}
          canDelete={canDelete}
          currentUserName={actorName}
          initialClientId={client.id}
          hideClientSelector
          onUpdateState={onUpdateState}
          onNavigateClientArea={(cid, tab) => {
            if (cid && cid !== client.id) onSelectClient(cid);
            if (tab) setSubTab(tab);
          }}
          onOpenClientInCrm={onOpenClientInCrm}
          onNavigateHr={() => onOpenPessoal?.()}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'painel_financeiro' && (
        <ClientFinancialHubDashboard
          client={client}
          state={isolatedClientState}
          onNavigateTab={(tab) => setSubTab(tab)}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'contas_receber' && (
        <ClientFinancialPortalWorkspace
          client={client}
          state={isolatedClientState}
          registeredCompanies={state.c}
          isCompanyRestricted={isCompanyRestricted}
          actorName={actorName}
          mode="contas_receber"
          canCreate
          canEdit
          canDelete={canDelete}
          canSyncCashFlow
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'contas_pagar' && (
        <ClientFinancialPortalWorkspace
          client={client}
          state={isolatedClientState}
          registeredCompanies={state.c}
          isCompanyRestricted={isCompanyRestricted}
          actorName={actorName}
          mode="contas_pagar"
          canCreate
          canEdit
          canDelete={canDelete}
          canSyncCashFlow
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'relatorios_fin' && (
        <UnifiedReportsCenterPanel
          mode="portal"
          state={isolatedClientState}
          activeClient={client}
          actorName={actorName}
          canDownload
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'escrituracao' && (
        <ClientFinancialPortalWorkspace
          client={client}
          state={isolatedClientState}
          registeredCompanies={state.c}
          isCompanyRestricted={isCompanyRestricted}
          actorName={actorName}
          mode="entradas_saidas"
          canCreate
          canEdit
          canDelete={canDelete}
          canSyncCashFlow
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'docs' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              title="Categorias com anexo"
              value={String(attachedDocTypes.length)}
              subtitle="Exibindo somente tipos anexados"
              accentColor="#0E7A4F"
            />
            <KpiCard
              title="Arquivos anexados"
              value={String(companyDocs.length)}
              subtitle="Neste filtro de origem"
              accentColor="#0B1F40"
            />
            <KpiCard
              title="Vencidos"
              value={String(expiredCount)}
              subtitle="Renovação necessária"
              accentColor="#B03A2E"
            />
            <KpiCard
              title="A vencer (30d)"
              value={String(expiring30Count)}
              subtitle="Atenção de validade"
              accentColor="#B86E00"
            />
          </div>

          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3.5 flex flex-wrap items-center justify-between gap-3">
            {renderDirFilterPills()}
            <div className="flex flex-wrap items-center gap-2">
              {missingTypes.length > 0 && chargeMissingWa && (
                <a
                  href={chargeMissingWa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] whitespace-nowrap"
                >
                  Cobrar via WhatsApp
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {missingDefaultsCount > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreDefaultTypes}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  Restaurar tipos padrão
                </button>
              )}
              <button
                type="button"
                onClick={() => openTypeModal('doc')}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Novo tipo
              </button>
              <button
                type="button"
                onClick={() => openDocModal({ cat: 'doc' })}
                className="inline-flex items-center gap-1 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar documento
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {attachedDocTypes.length === 0 ? (
              <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-8 text-center space-y-3">
                <p className="text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nenhum documento anexado ainda para esta empresa. Assim que você subir um documento, a categoria correspondente aparecerá automaticamente aqui.
                </p>
                <button
                  type="button"
                  onClick={() => openDocModal({ cat: 'doc' })}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar primeiro documento
                </button>
              </div>
            ) : (
              attachedDocTypes.map((dt) => {
                const items = companyDocs.filter((d) => d.tp === dt.id);
                const firstValidity = items
                  .map((d) => getValidityInfo(dt, d.ref, today))
                  .find((v) => v !== null);
                return (
                  <section
                    key={dt.id}
                    className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden"
                  >
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#F1F3F9]/60 dark:bg-[#17263F]/60 border-b border-[#E0E4EC] dark:border-[#22314D]">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {dt.nome}
                      </span>
                      {items.length > 0 ? (
                        <StatusLabel
                          tone={
                            firstValidity?.tone === 'v'
                              ? 'danger'
                              : firstValidity?.tone === 'a'
                                ? 'warning'
                                : 'success'
                          }
                          label={
                            firstValidity
                              ? firstValidity.label
                              : `${items.length} arquivo(s)`
                          }
                          showCheck={!firstValidity || firstValidity.tone === 'p'}
                        />
                      ) : (
                        <StatusLabel tone="neutral" label="Pendente" />
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openTypeModal('doc', dt)}
                        title="Editar tipo"
                        className="p-1.5 rounded-lg hover:bg-white dark:hover:bg-[#111F36] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openDocModal({ cat: 'doc', defaultTypeId: dt.id })}
                        className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer whitespace-nowrap"
                      >
                        + Enviar
                      </button>
                    </div>
                  </div>

                  {items.length > 0 && (
                    <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                      {items.map((doc) => {
                        const valInfo = getValidityInfo(dt, doc.ref, today);
                        return (
                          <div
                            key={doc.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded bg-[#F1F3F9] dark:bg-[#17263F] px-1.5 py-0.5 text-[11px] font-extrabold text-[#8C6A12] dark:text-[#D4A437]">
                                  {fileExtension(doc.nome).toUpperCase().slice(0, 4)}
                                </span>
                                <span className="font-semibold truncate">{doc.nome}</span>
                                {doc.driveFileId && (
                                  <a
                                    href={doc.driveWebViewLink || '#'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Salvo na pasta do Google Drive do cliente"
                                    className="inline-flex items-center gap-1 rounded bg-[#0E7A4F]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline"
                                  >
                                    <HardDrive className="h-2.5 w-2.5" />
                                    Drive
                                  </a>
                                )}
                                {doc.vis === false && (
                                  <span className="text-[11px] font-bold text-[#B03A2E] dark:text-[#F07B6E]">
                                    (Oculto no portal)
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#B3BFD3] flex flex-wrap gap-3">
                                <span>
                                  {getDocDirection(doc) === 'e' ? 'Enviado ao cliente' : 'Recebido do cliente'}
                                </span>
                                <span className="font-mono-num">{formatDate(doc.data)}</span>
                                <span className="font-mono-num">{formatFileSize(doc.tam)}</span>
                                {doc.ref && (
                                  <span>
                                    {dt.rl || 'Ref.'}: {dt.rt === 'date' ? formatDate(doc.ref) : doc.ref}
                                  </span>
                                )}
                                {valInfo && (
                                  <span
                                    className={
                                      valInfo.tone === 'v'
                                        ? 'text-[#B03A2E] font-bold'
                                        : valInfo.tone === 'a'
                                          ? 'text-[#B86E00] font-bold'
                                          : 'text-[#0E7A4F] font-bold'
                                    }
                                  >
                                    {valInfo.label}
                                  </span>
                                )}
                              </div>
                              {doc.desc && (
                                <div className="mt-0.5 text-[11px] text-[#355366] dark:text-[#9FC2D4] leading-snug">
                                  {doc.desc}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  onPreviewFile({
                                    mode: 'preview',
                                    name: doc.nome,
                                    url: doc.url,
                                    aid: doc.aid,
                                    docId: doc.id,
                                    driveWebViewLink: doc.driveWebViewLink,
                                  })
                                }
                                className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                              >
                                Visualizar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadDoc(doc)}
                                className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                              >
                                Baixar
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onPreviewFile({
                                    mode: 'forward',
                                    name: doc.nome,
                                    url: doc.url,
                                    aid: doc.aid,
                                    docId: doc.id,
                                    driveWebViewLink: doc.driveWebViewLink,
                                    phone: client.tel,
                                  })
                                }
                                className="text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer"
                              >
                                Encaminhar
                              </button>
                              <button
                                type="button"
                                onClick={() => openDocModal({ cat: 'doc', replacing: doc })}
                                title="Substituir arquivo"
                                className="p-1 rounded-lg hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openDocModal({ cat: 'doc', editing: doc })}
                                title="Editar"
                                className="p-1 rounded-lg hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDoc(doc)}
                                  title="Excluir"
                                  className="p-1 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
                );
              })
            )}
          </div>
        </div>
      )}

      {subTab === 'guias' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              title="Pendentes"
              value={String(pendingGuides.length)}
              subtitle="Aguardando pagamento"
              accentColor="#C9A23A"
            />
            <KpiCard
              title="Vencidas"
              value={String(overdueGuides.length)}
              subtitle={brl(sumValues(overdueGuides))}
              accentColor="#B03A2E"
            />
            <KpiCard
              title="Pagas"
              value={String(paidGuides.length)}
              subtitle={brl(sumValues(paidGuides))}
              accentColor="#0E7A4F"
            />
            <KpiCard
              title="Total pendente"
              value={brl(sumValues(pendingGuides))}
              accentColor="#0B1F40"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3.5">
            {renderDirFilterPills()}
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <input
                type="search"
                placeholder="Buscar guia por arquivo, observação, competência..."
                value={gSearch}
                onChange={(e) => setGSearch(e.target.value)}
                className="flex-1 min-w-[200px] rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
              />
              <select
                aria-label="Filtrar tipo de guia"
                value={gTypeFilter}
                onChange={(e) => setGTypeFilter(e.target.value)}
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
              >
                <option value="">Todos os tipos</option>
                {guideTypes.map((gt) => (
                  <option key={gt.id} value={gt.id}>
                    {gt.nome}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filtrar situação da guia"
                value={gStatusFilter}
                onChange={(e) => setGStatusFilter(e.target.value)}
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
              >
                <option value="">Todas situações</option>
                <option value="pendente">Pendente</option>
                <option value="vencida">Vencida</option>
                <option value="paga">Paga</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openTypeModal('guia')}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-2 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                + Tipo de guia
              </button>
              <button
                type="button"
                onClick={() => openDocModal({ cat: 'guia' })}
                className="inline-flex items-center gap-1 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-sm font-bold cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                Nova guia
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
            {filteredGuides.length ? (
              <table className="w-full text-sm border-collapse min-w-[700px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-3">Guia</th>
                    <th className="px-4 py-3">Competência</th>
                    <th className="px-4 py-3">Vencimento</th>
                    <th className="px-4 py-3 text-right">Valor</th>
                    <th className="px-4 py-3">Situação</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {filteredGuides.map((g) => {
                    const typeName = state.tp.find((t) => t.id === g.tp)?.nome || 'Guia';
                    const isPaid = g.gst === 'g';
                    const isOverdue = !isPaid && g.venc && g.venc < today;
                    return (
                      <tr key={g.id} className="hover:bg-[#F1F3F9]/60 dark:hover:bg-[#17263F]/60">
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold">{typeName}</span>
                            {g.driveFileId && (
                              <a
                                href={g.driveWebViewLink || '#'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded bg-[#0E7A4F]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline"
                              >
                                <HardDrive className="h-2.5 w-2.5" />
                                Drive
                              </a>
                            )}
                          </div>
                          <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                            {g.nome}
                            {g.desc ? ` · ${g.desc}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3">{formatReference(g.ref)}</td>
                        <td className="px-4 py-3 font-mono-num whitespace-nowrap">{formatDate(g.venc)}</td>
                        <td className="px-4 py-3 text-right font-mono-num font-bold whitespace-nowrap">
                          {g.valor ? brl(g.valor) : '—'}
                        </td>
                        <td className="px-4 py-3">
                          {isPaid ? (
                            <StatusLabel tone="success" label="Paga" showCheck />
                          ) : isOverdue ? (
                            <StatusLabel tone="danger" label="Vencida" />
                          ) : (
                            <StatusLabel tone="warning" label="Pendente" />
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleToggleGuidePaid(g)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1 text-xs font-bold hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {isPaid ? 'Reabrir' : 'Marcar paga'}
                            </button>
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
                              className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                            >
                              Visualizar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadDoc(g)}
                              className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                            >
                              Baixar
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onPreviewFile({
                                  mode: 'forward',
                                  name: g.nome,
                                  url: g.url,
                                  aid: g.aid,
                                  docId: g.id,
                                  driveWebViewLink: g.driveWebViewLink,
                                  phone: client.tel,
                                  customText: `Olá ${client.nome}, segue a guia ${typeName}${g.ref ? ` (${formatReference(g.ref)})` : ''}${g.venc ? `, vencimento ${formatDate(g.venc)}` : ''}${g.valor ? `, no valor de ${brl(g.valor)}` : ''}`,
                                })
                              }
                              className="text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer"
                            >
                              Encaminhar
                            </button>
                            <button
                              type="button"
                              onClick={() => openDocModal({ cat: 'guia', editing: g })}
                              title="Editar"
                              className="p-1 rounded-lg hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteDoc(g)}
                                title="Excluir"
                                className="p-1 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                Nenhuma guia registrada para este cliente.
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'todos' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard title="Total de arquivos" value={String(countAll)} accentColor="#0B1F40" />
            <KpiCard title="Recebidos do cliente" value={String(countReceived)} accentColor="#0E7A4F" />
            <KpiCard title="Enviados ao cliente" value={String(countSent)} accentColor="#C9A23A" />
            <KpiCard title="Espaço utilizado" value={formatFileSize(totalBytes)} accentColor="#4B5A73" />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => quickFileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                quickFileInputRef.current?.click();
              }
            }}
            className={`rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition ${
              dragging
                ? 'border-[#8C6A12] bg-[#F1F3F9] dark:border-[#D4A437] dark:bg-[#17263F]'
                : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] hover:border-[#8C6A12] dark:hover:border-[#D4A437]'
            }`}
          >
            <Upload className="h-5 w-5 mx-auto mb-1.5 text-[#8C6A12] dark:text-[#D4A437]" />
            <p className="text-sm font-bold">Envio rápido: arraste arquivos aqui ou clique para anexar</p>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Salva diretamente em &ldquo;Outros documentos&rdquo; com armazenamento local persistente.
            </p>
            <input
              ref={quickFileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  handleQuickUploadFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3.5">
            {renderDirFilterPills()}
            <input
              type="search"
              placeholder="Buscar em todos os arquivos..."
              value={allSearch}
              onChange={(e) => setAllSearch(e.target.value)}
              className="flex-1 min-w-[200px] rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
            />
            <select
              aria-label="Filtrar categoria"
              value={allCatFilter}
              onChange={(e) => setAllCatFilter(e.target.value)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
            >
              <option value="">Todas categorias</option>
              <option value="doc">Documentos</option>
              <option value="guia">Guias</option>
              <option value="recibo">Recibos</option>
            </select>
            <select
              aria-label="Filtrar tipo"
              value={allTypeFilter}
              onChange={(e) => setAllTypeFilter(e.target.value)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
            >
              <option value="">Todos tipos</option>
              {state.tp.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nome}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar formato"
              value={allFmtFilter}
              onChange={(e) => setAllFmtFilter(e.target.value)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
            >
              <option value="">Todos formatos</option>
              <option value="pdf">PDF</option>
              <option value="img">Imagens</option>
              <option value="other">Outros</option>
            </select>
            <select
              aria-label="Agrupamento"
              value={allGroupBy}
              onChange={(e) => setAllGroupBy(e.target.value as 'tipo' | 'dir' | 'none')}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm"
            >
              <option value="tipo">Agrupar por tipo</option>
              <option value="dir">Agrupar por origem</option>
              <option value="none">Sem agrupamento</option>
            </select>
          </div>

          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
            {filteredAllDocs.length ? (
              <table className="w-full text-sm border-collapse min-w-[660px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-3">Arquivo</th>
                    <th className="px-4 py-3">Categoria / Tipo</th>
                    <th className="px-4 py-3">Origem</th>
                    <th className="px-4 py-3">Data</th>
                    <th className="px-4 py-3 text-right">Tamanho</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {[...filteredAllDocs]
                    .sort((a, b) => {
                      if (allGroupBy === 'tipo') return (a.tp || '').localeCompare(b.tp || '');
                      if (allGroupBy === 'dir') return getDocDirection(a).localeCompare(getDocDirection(b));
                      return b.data.localeCompare(a.data);
                    })
                    .map((d) => {
                      const cat = getDocCategory(d);
                      const typeLabel =
                        cat === 'recibo'
                          ? 'Recibo de quitação'
                          : state.tp.find((t) => t.id === d.tp)?.nome || 'Outros documentos';
                      return (
                        <tr key={d.id} className="hover:bg-[#F1F3F9]/60 dark:hover:bg-[#17263F]/60">
                          <td className="px-4 py-2.5 font-semibold">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{d.nome}</span>
                              {d.driveFileId && (
                                <a
                                  href={d.driveWebViewLink || '#'}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded bg-[#0E7A4F]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline"
                                >
                                  <HardDrive className="h-2.5 w-2.5" />
                                  Drive
                                </a>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5">{typeLabel}</td>
                          <td className="px-4 py-2.5 text-xs">
                            {getDocDirection(d) === 'e' ? 'Enviado ao cliente' : 'Recebido do cliente'}
                          </td>
                          <td className="px-4 py-2.5 font-mono-num">{formatDate(d.data)}</td>
                          <td className="px-4 py-2.5 text-right font-mono-num">{formatFileSize(d.tam)}</td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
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
                              className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                            >
                              Visualizar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadDoc(d)}
                              className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                            >
                              Baixar
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteDoc(d)}
                                className="text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer"
                              >
                                Excluir
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                Nenhum arquivo encontrado.
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'clientes' && (
        <CompanyCustomersWorkspace
          state={state}
          client={client}
          mode="client_area"
          actorName={actorName}
          canCreate
          canEdit
          canDelete={canDelete}
          portalFeatureEnabled={Boolean(clientPortalPerms.clientes ?? true)}
          onTogglePortalFeature={(enabled) =>
            handleToggleClientPortalFeature('clientes', enabled)
          }
          autoOpenCreateSignal={openNewCustomerSignal}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'fornecedores' && (
        <SuppliersWorkspace
          state={isolatedClientState}
          mode="client_area"
          scopeClientId={client.id}
          actorName={actorName}
          canCreate
          canEdit
          canDelete={canDelete}
          portalFeatureEnabled={Boolean(clientPortalPerms.fornecedores)}
          onTogglePortalFeature={(enabled) =>
            handleToggleClientPortalFeature('fornecedores', enabled)
          }
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'emissoes' && (
        <div className="space-y-4">
          <ClientReceivedQuotesSection
            client={client}
            state={isolatedClientState}
            allowStatusActions
            onUpdateState={onUpdateState}
            onPreviewFile={onPreviewFile}
            onNotify={onNotify}
          />

          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Emissões comerciais de {client.nome}
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                {clientPortalPerms.emitRec || clientPortalPerms.emitOrc
                  ? 'Emissão direta ativa para esta empresa. Os documentos gerados usam o cabeçalho e CNPJ do próprio cliente.'
                  : 'Marque as caixinhas acima para liberar que o próprio cliente emita recibos e orçamentos pelo portal.'}
              </p>
            </div>
            <div className="inline-flex rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
              <button
                type="button"
                onClick={() => setEmissionSubTab('recibos')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  emissionSubTab === 'recibos'
                    ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                Recibos do cliente ({clientIssuedRecCount})
              </button>
              <button
                type="button"
                onClick={() => setEmissionSubTab('orcamentos')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  emissionSubTab === 'orcamentos'
                    ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                Orçamentos do cliente ({clientIssuedOrcCount})
              </button>
            </div>
          </div>

          {emissionSubTab === 'recibos' ? (
            <ReceiptsHubWorkspace
              state={isolatedClientState}
              issuerClient={client}
              canDelete={canDelete}
              onUpdateState={onUpdateState}
              onPreviewFile={onPreviewFile}
              onNotify={onNotify}
            />
          ) : (
            <QuotesWorkspace
              state={isolatedClientState}
              issuerClient={client}
              canDelete={canDelete}
              onUpdateState={onUpdateState}
              onPreviewFile={onPreviewFile}
              onNotify={onNotify}
            />
          )}
        </div>
      )}

      {subTab === 'experiencia' && (
        <ClientRadarHub
          client={client}
          mode="admin"
          radarNiches={state.config.radarNiches}
          radarNicheTagsByUrl={state.radarNicheTagsByUrl}
          onUpdateState={onUpdateState}
          onNotify={onNotify}
        />
      )}

      {subTab === 'tutoriais' && (
        <TutorialAccessManagerPanel
          state={state}
          currentUserRole={currentUserRole}
          actorName={actorName}
          fixedClientId={client.id}
          onUpdateState={onUpdateState}
          onNotify={onNotify}
        />
      )}

      {/* Document / Guide Upload Modal */}
      <Modal
        open={docModal.open}
        title={
          docModal.replacing
            ? `Substituir ${docModal.replacing.nome}`
            : docModal.editing
              ? `Editar ${docModal.cat === 'guia' ? 'guia' : 'documento'}`
              : docModal.cat === 'guia'
                ? 'Nova guia de pagamento'
                : 'Adicionar documento'
        }
        onClose={() => setDocModal({ open: false, cat: 'doc' })}
      >
        <form onSubmit={handleSaveDoc} className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4A437]/30 bg-[#FAFBFD] dark:bg-[#0D1A2E] px-3 py-2">
            <p className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              Dite tipo, direção, referência{docModal.cat === 'guia' ? ', valor e vencimento' : ' e descrição'}.
            </p>
            <VoiceFormButton
              context={docVoiceContext}
              onApplyValues={handleApplyDocVoice}
              sessionKey={docModal.editing?.id || `novo-doc-${docModal.cat}`}
              compact
              onNotify={onNotify}
              exampleHint={
                docModal.cat === 'guia'
                  ? 'Cadastre guia DAS enviada ao cliente no valor de oitocentos e cinquenta reais, vencimento dia 20.'
                  : 'Registre documento de contrato social recebido do cliente com descrição de alteração contratual.'
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              {docModal.cat === 'guia' ? 'Tipo da guia' : 'Tipo do documento'}
              <select
                value={dTypeId}
                onChange={(e) => setDTypeId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {(docModal.cat === 'guia' ? guideTypes : docTypes).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Origem / Direção
              <select
                value={dDir}
                onChange={(e) => setDDir(e.target.value as DocDirection)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="r">Recebido do cliente</option>
                <option value="e">Enviado ao cliente</option>
              </select>
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Arquivo {docModal.editing ? '(opcional — manter atual se vazio)' : ''}
            <input
              type="file"
              onChange={(e) => setDFile(e.target.files?.[0] || null)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          {docModal.cat === 'guia' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Competência
                <input
                  type="month"
                  value={dRef}
                  onChange={(e) => setDRef(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Vencimento
                <input
                  type="date"
                  value={dVenc}
                  onChange={(e) => setDVenc(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Valor (R$)
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={dValor}
                  onChange={(e) => setDValor(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>
          ) : (
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              {selectedModalDocType?.rl || 'Data / Referência'}
              <input
                type={selectedModalDocType?.rt === 'date' ? 'date' : 'text'}
                value={dRef}
                onChange={(e) => setDRef(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
          )}

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Observação / Descrição
            <input
              value={dDesc}
              onChange={(e) => setDDesc(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="space-y-2 pt-1">
            {docModal.cat === 'guia' && (
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={dPaid}
                  onChange={(e) => setDPaid(e.target.checked)}
                  className="h-4 w-4 accent-[#0B1F40]"
                />
                <span>Guia já está paga</span>
              </label>
            )}
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Visibilidade e liberação para a Área do Cliente
              <select
                value={dVisibilidade}
                onChange={(e) => {
                  const next = e.target.value as InformationVisibility;
                  setDVisibilidade(next);
                  setDVis(next === 'compartilhado');
                }}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="compartilhado">Liberado no portal do cliente</option>
                <option value="aguardando_aprovacao">Aguardando aprovação/conferência (oculto ao cliente)</option>
                <option value="interno">Uso interno do escritório (nunca aparece ao cliente)</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={dVis}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setDVis(checked);
                  setDVisibilidade(checked ? 'compartilhado' : 'interno');
                }}
                className="h-4 w-4 accent-[#0B1F40]"
              />
              <span>Liberar imediatamente na Área do Cliente</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDocModal({ open: false, cat: 'doc' })}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Salvar
            </button>
          </div>
        </form>
      </Modal>

      {/* Document Type Modal */}
      <Modal
        open={typeModal.open}
        title={typeModal.editing ? 'Editar tipo' : `Novo tipo de ${typeModal.cat === 'guia' ? 'guia' : 'documento'}`}
        onClose={() => setTypeModal({ open: false, cat: 'doc' })}
      >
        <form onSubmit={handleSaveType} className="space-y-3.5">
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Nome do tipo
            <input
              required
              value={tNome}
              onChange={(e) => setTNome(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>
          {typeModal.cat === 'doc' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Rótulo do campo de data/validade
                <input
                  value={tRl}
                  onChange={(e) => setTRl(e.target.value)}
                  placeholder="Ex.: Validade ou Exercício"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Formato do campo
                <select
                  value={tRt}
                  onChange={(e) => setTRt(e.target.value === 'text' ? 'text' : 'date')}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                >
                  <option value="date">Data (calendário)</option>
                  <option value="text">Texto livre (ex.: ano)</option>
                </select>
              </label>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={tMulti}
              onChange={(e) => setTMulti(e.target.checked)}
              className="h-4 w-4 accent-[#0B1F40]"
            />
            <span>Permitir múltiplos arquivos neste tipo</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTypeModal({ open: false, cat: 'doc' })}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Salvar tipo
            </button>
          </div>
        </form>
      </Modal>

      <BrandCustomizationModal
        open={brandModalOpen}
        title={`Identidade visual da empresa — ${client.nome}`}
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
            `Atualizou logo e slogan da empresa ${client.nome}`,
          );
          onNotify('Logo e slogan da empresa atualizados.', true);
        }}
        onNotify={onNotify}
      />

      <OwnManualSignatureModal
        open={ownSignatureModalOpen}
        company={client}
        onClose={() => setOwnSignatureModalOpen(false)}
        onNotify={onNotify}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={deleteTarget?.label}
        onConfirm={() => deleteTarget?.onConfirm()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
