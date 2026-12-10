import { FormEvent, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FileSignature,
  Hash,
  LayoutGrid,
  Link2,
  Pencil,
  Percent,
  Plus,
  RefreshCw,
  ShieldCheck,
  Star,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppState,
  Contract,
  ContractStatus,
  DocumentItem,
  Plan,
  PlanAdjustmentIndex,
  PlanBillingCycle,
  PlanPriceTier,
} from '../types/apex';
import {
  associateOrphanContractToClient,
  CONTRACT_STATUS_META,
  findOrphanContracts,
  isContractLockedBySignature,
  resolveContractEffectiveStatus,
  resolveContractPlanDisplay,
} from '../utils/clientContractsEngine';
import {
  generateNextContractCode,
  getClientCode,
  matchesContractQuickCodeFilter,
  matchesEntityCodeFilter,
} from '../utils/entityCodes';
import { buildContractRenewalRecord } from '../utils/contractDetails';
import {
  generateContractInstallments,
  getClientName,
  getContractExpirationInfo,
  getEntryPaidAmount,
  getEntryRemainingAmount,
  PAYMENT_METHODS,
  roundCurrency,
  sumValues,
} from '../utils/finance';
import { brl, formatDate, uid } from '../utils/format';
import { formatSignatureTimestampBr } from '../utils/digitalSignature';
import {
  applyContractAdjustment,
  applyContractEdit,
  buildContractsCsv,
  buildPlansOverviewMetrics,
  duplicatePlanItem,
  getPlanServicePreview,
  isFutureUntouchedInstallment,
  PLAN_ADJUSTMENT_INDEX_LABELS,
  PLAN_BILLING_CYCLE_LABELS,
} from '../utils/plansAndContracts';
import { storeUploadedBlob, triggerDownload } from '../utils/storage';
import { ContractDetailsModal } from './ContractDetailsModal';
import { PreviewTarget } from './FilePreviewModal';
import { ConfirmDeleteModal, Modal } from './Modal';
import { StatusLabel } from './StatusBadge';

export interface PlansAndContractsWorkspaceProps {
  state: AppState;
  activeClientId?: string;
  actorName?: string;
  canDelete: boolean;
  today: string;
  defaultCatalogExpanded?: boolean;
  onOpenClientContracts?: (clientId: string) => void;
  onSelectContractParcels: (contractId: string) => void;
  onRequestSignature?: (contract: Contract) => void;
  onOpenCertSignature?: (contract: Contract) => void;
  onCompleteSignature?: (contract: Contract) => void;
  onOpenSignatureAudit?: (contract: Contract) => void;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const BILLING_CYCLES: PlanBillingCycle[] = ['mensal', 'trimestral', 'semestral', 'anual'];
const ADJUSTMENT_INDICES: PlanAdjustmentIndex[] = [
  'IPCA',
  'IGPM',
  'INPC',
  'Salario Minimo',
  'Fixo',
];

export function PlansAndContractsWorkspace({
  state,
  activeClientId = '',
  actorName = 'Equipe APEX',
  canDelete,
  today,
  defaultCatalogExpanded = false,
  onOpenClientContracts,
  onSelectContractParcels,
  onRequestSignature,
  onOpenCertSignature,
  onCompleteSignature,
  onOpenSignatureAudit,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: PlansAndContractsWorkspaceProps) {
  // Catalog UI state (compact summary by default; expandable for full catalog management)
  const [catalogExpanded, setCatalogExpanded] = useState(Boolean(defaultCatalogExpanded));
  const [catalogView, setCatalogView] = useState<'cards' | 'compare'>('cards');
  const [planStatusFilter, setPlanStatusFilter] = useState<'ativo' | 'todos' | 'arquivado'>('ativo');
  const [orphanClientTarget, setOrphanClientTarget] = useState<Record<string, string>>({});

  // Contract filters
  const [ctCodeFilter, setCtCodeFilter] = useState('');
  const [ctQuery, setCtQuery] = useState('');
  const [ctPlanFilter, setCtPlanFilter] = useState('');
  const [ctSitFilter, setCtSitFilter] = useState('');
  const [ctSort, setCtSort] = useState('exp');

  // Modals
  const [detailContractId, setDetailContractId] = useState<string | null>(null);
  const [planModal, setPlanModal] = useState<{ open: boolean; editing?: Plan }>({ open: false });
  const [tierModal, setTierModal] = useState<{
    open: boolean;
    plan?: Plan;
    editing?: PlanPriceTier;
  }>({ open: false });
  const [contractModal, setContractModal] = useState<{ open: boolean; editing?: Contract }>({
    open: false,
  });
  const [adjustTarget, setAdjustTarget] = useState<Contract | null>(null);
  const [vigenciaTarget, setVigenciaTarget] = useState<Contract | null>(null);
  const [vigenciaFim, setVigenciaFim] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{
    label: string;
    onConfirm: () => void;
  } | null>(null);

  // Plan form fields
  const [pNome, setPNome] = useState('');
  const [pPublico, setPPublico] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pPeriodicidade, setPPeriodicidade] = useState<PlanBillingCycle>('mensal');
  const [pReajuste, setPReajuste] = useState<PlanAdjustmentIndex>('IPCA');
  const [pStatus, setPStatus] = useState<'ativo' | 'arquivado'>('ativo');
  const [pDestaque, setPDestaque] = useState(false);
  const [pBeneficiosText, setPBeneficiosText] = useState('');

  // Tier form fields
  const [tLabel, setTLabel] = useState('');
  const [tValor, setTValor] = useState('');

  // Contract create/edit form fields
  const [cCli, setCCli] = useState('');
  const [cPlanId, setCPlanId] = useState('');
  const [cTierVal, setCTierVal] = useState('');
  const [cValor, setCValor] = useState('');
  const [cDia, setCDia] = useState('10');
  const [cFormaPagamento, setCFormaPagamento] = useState<string>(PAYMENT_METHODS[0]);
  const [cReajusteIndice, setCReajusteIndice] = useState<PlanAdjustmentIndex>('IPCA');
  const [cStatus, setCStatus] = useState<ContractStatus>('ativo');
  const [cIni, setCIni] = useState(today.slice(0, 7));
  const [cParcels, setCParcels] = useState('12');
  const [cFim, setCFim] = useState('');
  const [cObs, setCObs] = useState('');
  const [cSyncFuture, setCSyncFuture] = useState(true);

  // Adjustment modal fields
  const [adjPercent, setAdjPercent] = useState('5');
  const [adjIndex, setAdjIndex] = useState<PlanAdjustmentIndex>('IPCA');
  const [adjSyncFuture, setAdjSyncFuture] = useState(true);

  const scopedContracts = useMemo(
    () => (activeClientId ? state.m.filter((m) => m.cli === activeClientId) : state.m),
    [state.m, activeClientId],
  );

  const scopedEntries = useMemo(
    () => (activeClientId ? state.l.filter((l) => l.cli === activeClientId) : state.l),
    [state.l, activeClientId],
  );

  const overview = useMemo(
    () => buildPlansOverviewMetrics(state.pl, scopedContracts, scopedEntries, today),
    [state.pl, scopedContracts, scopedEntries, today],
  );

  const visiblePlans = useMemo(() => {
    return state.pl.filter((p) => {
      const isArchived = p.status === 'arquivado';
      if (planStatusFilter === 'ativo') return !isArchived;
      if (planStatusFilter === 'arquivado') return isArchived;
      return true;
    });
  }, [state.pl, planStatusFilter]);

  const orphanContracts = useMemo(
    () => findOrphanContracts(state.m, state.c),
    [state.m, state.c],
  );

  const clientIdsSet = useMemo(() => new Set(state.c.map((c) => c.id)), [state.c]);

  const handleAssociateOrphan = (contract: Contract) => {
    const targetClientId = orphanClientTarget[contract.id] || state.c[0]?.id;
    const targetClient = state.c.find((c) => c.id === targetClientId);
    if (!targetClient) {
      onNotify('Selecione um cliente válido para associar este contrato.');
      return;
    }
    const associated = associateOrphanContractToClient({
      contract,
      client: targetClient,
      plans: state.pl,
      provider: state.config.prest,
      today,
      responsavel: actorName,
    });
    onUpdateState(
      (prev) => ({
        ...prev,
        m: prev.m.map((item) => (item.id === contract.id ? associated : item)),
        l: prev.l.map((entry) =>
          entry.mid === contract.id ? { ...entry, cli: targetClient.id } : entry,
        ),
      }),
      `Associou contrato preservado ${contract.codigo || contract.id} ao cliente ${targetClient.nome}`,
    );
    onNotify(`Contrato ${contract.codigo || ''} associado a ${targetClient.nome}.`, true);
  };

  const enrichedContracts = useMemo(() => {
    return scopedContracts
      .map((m) => {
        const parcels = state.l.filter((l) => l.mid === m.id);
        const open = parcels
          .filter((l) => getEntryRemainingAmount(l) > 0)
          .sort((a, b) => a.venc.localeCompare(b.venc));
        const overdueCount = open.filter((l) => l.venc < today).length;
        const plan = state.pl.find((p) => p.id === m.pl);
        const planDisplay = resolveContractPlanDisplay(m, state.pl);
        const effectiveStatus = resolveContractEffectiveStatus(m, parcels, today);
        const hasLinkedClient = clientIdsSet.has(m.cli);
        const clientCode = hasLinkedClient ? getClientCode(state.c, m.cli) : '';
        const clientName = hasLinkedClient ? getClientName(state.c, m.cli) : 'Sem cliente vinculado';
        const sit =
          effectiveStatus === 'suspenso' ||
          effectiveStatus === 'cancelado' ||
          effectiveStatus === 'pendente' ||
          effectiveStatus === 'vencido'
            ? effectiveStatus
            : overdueCount
              ? 'atraso'
              : open.length
                ? 'dia'
                : 'quit';
        const expiration = getContractExpirationInfo(m, parcels, today);
        const futureUntouchedCount = parcels.filter((l) =>
          isFutureUntouchedInstallment(l, m.id, today),
        ).length;
        return {
          m,
          hasLinkedClient,
          clientCode,
          clientName,
          parcels,
          paidCount: parcels.filter((l) => getEntryRemainingAmount(l) <= 0).length,
          nextParcel: open[0],
          overdueCount,
          plan,
          planDisplay,
          effectiveStatus,
          sit,
          expiration,
          futureUntouchedCount,
        };
      })
      .filter((x) => {
        if (
          ctCodeFilter.trim() &&
          !matchesContractQuickCodeFilter(x.m.codigo, x.clientCode, ctCodeFilter)
        ) {
          return false;
        }
        if (ctQuery.trim()) {
          const q = ctQuery.trim().toLowerCase();
          const matchText =
            x.clientName.toLowerCase().includes(q) ||
            x.clientCode.toLowerCase().includes(q) ||
            (x.m.codigo || '').toLowerCase().includes(q) ||
            x.planDisplay.planNome.toLowerCase().includes(q) ||
            matchesEntityCodeFilter(x.clientCode, ctQuery);
          if (!matchText) return false;
        }
        if (ctPlanFilter && (ctPlanFilter === '-' ? x.m.pl : x.m.pl !== ctPlanFilter)) {
          return false;
        }
        if (ctSitFilter === 'expirando') {
          return x.expiration.daysRemaining !== null && x.expiration.daysRemaining <= 30;
        }
        if (ctSitFilter && x.sit !== ctSitFilter && x.effectiveStatus !== ctSitFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (ctSort === 'codigo')
          return (a.m.codigo || a.clientCode || '').localeCompare(
            b.m.codigo || b.clientCode || '',
          );
        if (ctSort === 'valor') return b.m.valor - a.m.valor;
        if (ctSort === 'venc')
          return (a.nextParcel?.venc || '9999').localeCompare(b.nextParcel?.venc || '9999');
        if (ctSort === 'exp')
          return (a.expiration.expirationDate || '9999').localeCompare(
            b.expiration.expirationDate || '9999',
          );
        return a.clientName.localeCompare(b.clientName);
      });
  }, [
    scopedContracts,
    clientIdsSet,
    state.l,
    state.pl,
    state.c,
    today,
    ctCodeFilter,
    ctQuery,
    ctPlanFilter,
    ctSitFilter,
    ctSort,
  ]);

  // --- Handlers: Plans ---
  const openPlanDialog = (editing?: Plan) => {
    setPNome(editing?.nome || '');
    setPPublico(editing?.publicoAlvo || '');
    setPDesc(editing?.desc || '');
    setPPeriodicidade(editing?.periodicidade || 'mensal');
    setPReajuste(editing?.reajusteIndice || 'IPCA');
    setPStatus(editing?.status || 'ativo');
    setPDestaque(Boolean(editing?.destaque));
    setPBeneficiosText((editing?.beneficios || []).join('\n'));
    setPlanModal({ open: true, editing });
  };

  const handleSavePlan = (e: FormEvent) => {
    e.preventDefault();
    const cleanNome = pNome.trim();
    if (!cleanNome) return;
    const beneficios = pBeneficiosText
      .split('\n')
      .map((line) => line.replace(/^[-•*]\s*/, '').trim())
      .filter(Boolean);

    if (planModal.editing) {
      const id = planModal.editing.id;
      onUpdateState(
        (prev) => ({
          ...prev,
          pl: prev.pl.map((p) => {
            if (p.id === id) {
              return {
                ...p,
                nome: cleanNome,
                publicoAlvo: pPublico.trim() || undefined,
                desc: pDesc.trim(),
                periodicidade: pPeriodicidade,
                reajusteIndice: pReajuste,
                status: pStatus,
                destaque: pDestaque,
                beneficios,
              };
            }
            return pDestaque ? { ...p, destaque: false } : p;
          }),
        }),
        `Editou plano "${cleanNome}"`,
      );
      onNotify(`Plano "${cleanNome}" atualizado.`, true);
    } else {
      const newPlan: Plan = {
        id: uid(),
        nome: cleanNome,
        publicoAlvo: pPublico.trim() || undefined,
        desc: pDesc.trim(),
        periodicidade: pPeriodicidade,
        reajusteIndice: pReajuste,
        status: pStatus,
        destaque: pDestaque,
        beneficios,
        precos: [],
      };
      onUpdateState(
        (prev) => ({
          ...prev,
          pl: [
            ...(pDestaque ? prev.pl.map((p) => ({ ...p, destaque: false })) : prev.pl),
            newPlan,
          ],
        }),
        `Criou plano "${cleanNome}"`,
      );
      onNotify(`Plano "${cleanNome}" criado.`, true);
    }
    setPlanModal({ open: false });
  };

  const handleDuplicatePlan = (plan: Plan) => {
    const copy = duplicatePlanItem(plan, uid(), uid);
    onUpdateState(
      (prev) => ({
        ...prev,
        pl: [...prev.pl, copy],
      }),
      `Duplicou plano "${plan.nome}"`,
    );
    onNotify(`Plano "${copy.nome}" criado a partir de "${plan.nome}".`, true);
  };

  const handleToggleArchivePlan = (plan: Plan) => {
    const nextStatus = plan.status === 'arquivado' ? 'ativo' : 'arquivado';
    onUpdateState(
      (prev) => ({
        ...prev,
        pl: prev.pl.map((p) =>
          p.id === plan.id
            ? { ...p, status: nextStatus, destaque: nextStatus === 'arquivado' ? false : p.destaque }
            : p,
        ),
      }),
      `${nextStatus === 'arquivado' ? 'Arquivou' : 'Reativou'} plano "${plan.nome}"`,
    );
    onNotify(
      nextStatus === 'arquivado'
        ? `Plano "${plan.nome}" arquivado do catálogo ativo.`
        : `Plano "${plan.nome}" reativado no catálogo.`,
      true,
    );
  };

  const openTierDialog = (plan: Plan, editing?: PlanPriceTier) => {
    setTLabel(editing?.r || '');
    setTValor(editing ? String(editing.valor) : '');
    setTierModal({ open: true, plan, editing });
  };

  const handleSaveTier = (e: FormEvent) => {
    e.preventDefault();
    if (!tierModal.plan || !tLabel.trim() || !Number(tValor)) return;
    const planId = tierModal.plan.id;
    const val = roundCurrency(Number(tValor));

    onUpdateState(
      (prev) => ({
        ...prev,
        pl: prev.pl.map((p) => {
          if (p.id !== planId) return p;
          const nextPrecos = tierModal.editing
            ? p.precos.map((pr) =>
                pr.id === tierModal.editing?.id ? { ...pr, r: tLabel.trim(), valor: val } : pr,
              )
            : [...p.precos, { id: uid(), r: tLabel.trim(), valor: val }];
          return { ...p, precos: nextPrecos };
        }),
      }),
      `${tierModal.editing ? 'Editou' : 'Adicionou'} faixa de preço no plano "${tierModal.plan.nome}"`,
    );
    setTierModal({ open: false });
    onNotify('Faixa de preço atualizada.', true);
  };

  // --- Handlers: Contracts ---
  const openCreateContractDialog = (preselectedPlanId?: string) => {
    if (!state.c.length) {
      onNotify('Cadastre pelo menos um cliente antes de criar um contrato.');
      return;
    }
    const activePlans = state.pl.filter((p) => p.status !== 'arquivado');
    const availablePlans = activePlans.length ? activePlans : state.pl;
    if (!availablePlans.length) {
      onNotify('Cadastre pelo menos um plano antes de criar um contrato.');
      return;
    }
    const selectedPlan =
      (preselectedPlanId && state.pl.find((p) => p.id === preselectedPlanId)) || availablePlans[0];
    const firstTierVal = selectedPlan.precos[0]?.valor
      ? String(selectedPlan.precos[0].valor)
      : '';
    const defaultClient =
      (activeClientId && state.c.find((c) => c.id === activeClientId)?.id) || state.c[0].id;

    setCCli(defaultClient);
    setCPlanId(selectedPlan.id);
    setCTierVal(firstTierVal);
    setCValor(firstTierVal || '650');
    setCDia('10');
    setCFormaPagamento(PAYMENT_METHODS[0]);
    setCReajusteIndice(selectedPlan.reajusteIndice || 'IPCA');
    setCStatus('ativo');
    setCIni(today.slice(0, 7));
    setCParcels('12');
    setCFim('');
    setCObs('');
    setCSyncFuture(true);
    setContractModal({ open: true });
  };

  const openEditContractDialog = (contract: Contract) => {
    const plan = state.pl.find((p) => p.id === contract.pl);
    const matchingTier = plan?.precos.find(
      (t) => Math.abs(t.valor - contract.valor) < 0.01,
    );
    setCCli(contract.cli);
    setCPlanId(contract.pl);
    setCTierVal(matchingTier ? String(matchingTier.valor) : '');
    setCValor(String(contract.valor));
    setCDia(String(contract.dia));
    setCFormaPagamento(contract.formaPagamento || PAYMENT_METHODS[0]);
    setCReajusteIndice(contract.reajusteIndice || plan?.reajusteIndice || 'IPCA');
    setCStatus(contract.status || 'ativo');
    setCFim(contract.fim || '');
    setCObs(contract.observacoes || '');
    setCSyncFuture(true);
    setContractModal({ open: true, editing: contract });
  };

  const handleSaveContract = (e: FormEvent) => {
    e.preventDefault();
    const plan = state.pl.find((p) => p.id === cPlanId);
    const val = roundCurrency(Number(cValor));
    const dia = Math.max(1, Math.min(31, Math.round(Number(cDia))));
    if (!plan || !cCli || !val || !dia) return;

    if (contractModal.editing) {
      const target = contractModal.editing;
      const result = applyContractEdit(
        target,
        state.l,
        {
          pl: plan.id,
          planName: plan.nome,
          valor: val,
          dia,
          fim: cFim.trim() || undefined,
          formaPagamento: cFormaPagamento || undefined,
          reajusteIndice: cReajusteIndice,
          observacoes: cObs.trim() || undefined,
          status: cStatus,
        },
        today,
        cSyncFuture,
      );

      onUpdateState(
        (prev) => ({
          ...prev,
          m: prev.m.map((item) => (item.id === target.id ? result.updatedContract : item)),
          l: result.updatedEntries,
        }),
        `Editou contrato de ${getClientName(state.c, target.cli)} (${plan.nome} · ${brl(val)})`,
      );
      setContractModal({ open: false });
      onNotify(
        result.updatedInstallmentsCount > 0
          ? `Contrato atualizado (${result.updatedInstallmentsCount} parcela(s) futura(s) sincronizada(s)).`
          : 'Contrato atualizado.',
        true,
      );
      return;
    }

    const n = Number(cParcels);
    if (!n || n < 1) return;
    const contractCode = generateNextContractCode(state.m);
    const contract: Contract = {
      id: uid(),
      codigo: contractCode,
      cli: cCli,
      pl: plan.id,
      desc: `Mensalidade – Plano ${plan.nome}`,
      valor: val,
      dia,
      formaPagamento: cFormaPagamento || undefined,
      reajusteIndice: cReajusteIndice,
      status: cStatus,
      criadoEm: today,
      ...(cFim.trim() ? { fim: cFim.trim() } : {}),
      ...(cObs.trim() ? { observacoes: cObs.trim() } : {}),
    };
    const [y, mo] = cIni.split('-').map(Number);
    const installments = generateContractInstallments(contract, y, mo - 1, n);

    onUpdateState(
      (prev) => ({
        ...prev,
        m: [...prev.m, { ...contract, codigo: contract.codigo || generateNextContractCode(prev.m) }],
        l: [...prev.l, ...installments],
      }),
      `Criou contrato ${contractCode} ("${plan.nome}") para ${getClientName(state.c, cCli)} (${n}x de ${brl(val)})`,
    );
    setContractModal({ open: false });
    onNotify(`Contrato ${contractCode} criado com ${n} parcela(s).`, true);
  };

  const openAdjustDialog = (contract: Contract) => {
    const plan = state.pl.find((p) => p.id === contract.pl);
    setAdjPercent('5');
    setAdjIndex(contract.reajusteIndice || plan?.reajusteIndice || 'IPCA');
    setAdjSyncFuture(true);
    setAdjustTarget(contract);
  };

  const handleApplyAdjustment = (e: FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const pct = Number(adjPercent);
    if (!Number.isFinite(pct) || pct === 0) {
      onNotify('Informe um percentual de reajuste diferente de zero.');
      return;
    }
    try {
      const result = applyContractAdjustment(
        adjustTarget,
        state.l,
        pct,
        today,
        adjSyncFuture,
        adjIndex,
      );
      onUpdateState(
        (prev) => ({
          ...prev,
          m: prev.m.map((item) => (item.id === adjustTarget.id ? result.updatedContract : item)),
          l: result.updatedEntries,
        }),
        `Reajustou contrato de ${getClientName(state.c, adjustTarget.cli)} em ${pct > 0 ? '+' : ''}${pct}% (${PLAN_ADJUSTMENT_INDEX_LABELS[adjIndex]}: ${brl(result.previousValue)} → ${brl(result.newValue)})`,
      );
      setAdjustTarget(null);
      onNotify(
        `Reajuste aplicado (${brl(result.previousValue)} → ${brl(result.newValue)})${result.updatedInstallmentsCount > 0 ? ` · ${result.updatedInstallmentsCount} parcela(s) futura(s) atualizada(s)` : ''}.`,
        true,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível aplicar o reajuste.');
    }
  };

  const handleRenewContract = (contract: Contract, months = 12, note?: string) => {
    const safeMonths = Math.max(1, Math.min(60, Math.round(months || 12)));
    const existing = state.l
      .filter((l) => l.mid === contract.id)
      .sort((a, b) => b.venc.localeCompare(a.venc));
    const lastVenc = existing[0]?.venc || today;
    const [y, mo] = lastVenc.split('-').map(Number);
    const added = generateContractInstallments(contract, y, mo, safeMonths);
    const nextEndDate = added[added.length - 1]?.venc;
    const renewalRecord = buildContractRenewalRecord({
      id: uid(),
      data: today,
      vigenciaAnterior: contract.fim || lastVenc,
      novaVigencia: nextEndDate || contract.fim || today,
      mesesAdicionados: safeMonths,
      valorMensal: contract.valor,
      responsavel: actorName,
      observacao: note,
    });

    onUpdateState(
      (prev) => ({
        ...prev,
        m: prev.m.map((item) => {
          if (item.id !== contract.id) return item;
          const updatedFim =
            nextEndDate && (!item.fim || item.fim < nextEndDate) ? nextEndDate : item.fim;
          return {
            ...item,
            fim: updatedFim,
            renovacoes: [...(item.renovacoes || []), renewalRecord],
          };
        }),
        l: [...prev.l, ...added],
      }),
      `Renovou contrato ${contract.codigo ? `${contract.codigo} · ` : ''}${getClientName(state.c, contract.cli)} com +${safeMonths} parcela(s)`,
    );
    onNotify(`Contrato renovado com +${safeMonths} parcela(s).`, true);
  };

  const handleSaveVigencia = (e: FormEvent) => {
    e.preventDefault();
    if (!vigenciaTarget) return;
    const nextFim = vigenciaFim.trim() || undefined;
    const changed = Boolean(nextFim && nextFim !== vigenciaTarget.fim);
    const renewalRecord = changed
      ? buildContractRenewalRecord({
          id: uid(),
          data: today,
          vigenciaAnterior: vigenciaTarget.fim,
          novaVigencia: nextFim,
          mesesAdicionados: 0,
          valorMensal: vigenciaTarget.valor,
          responsavel: actorName,
          observacao: 'Vigência ajustada manualmente',
          tipo: 'vigencia',
        })
      : null;

    onUpdateState(
      (prev) => ({
        ...prev,
        m: prev.m.map((item) =>
          item.id === vigenciaTarget.id
            ? {
                ...item,
                fim: nextFim,
                ...(renewalRecord
                  ? { renovacoes: [...(item.renovacoes || []), renewalRecord] }
                  : {}),
              }
            : item,
        ),
      }),
      `Atualizou vigência do contrato ${vigenciaTarget.codigo ? `${vigenciaTarget.codigo} · ` : ''}${getClientName(state.c, vigenciaTarget.cli)}`,
    );
    setVigenciaTarget(null);
    onNotify('Data de expiração do contrato atualizada.', true);
  };

  const handleAttachExistingDoc = (contract: Contract, docId: string) => {
    const doc = state.d.find((d) => d.id === docId);
    if (!doc) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        d: prev.d.map((item) =>
          item.id === docId ? { ...item, contractId: contract.id } : item,
        ),
      }),
      `Vinculou documento "${doc.nome}" ao contrato ${contract.codigo || contract.id}`,
    );
    onNotify(`Documento "${doc.nome}" vinculado ao contrato.`, true);
  };

  const handleUploadContractDoc = async (contract: Contract, file: File) => {
    const docId = uid();
    const aid = `doc_${docId}`;
    const stored = await storeUploadedBlob(aid, file);
    const newDoc: DocumentItem = {
      id: docId,
      cli: contract.cli,
      contractId: contract.id,
      cat: 'doc',
      tp: 'Contrato',
      desc: 'Anexo do contrato',
      nome: file.name,
      data: today,
      aid: stored.aid,
      url: stored.url,
      tam: stored.sizeBytes,
      vis: true,
    };
    onUpdateState(
      (prev) => ({
        ...prev,
        d: [newDoc, ...prev.d],
      }),
      `Anexou documento "${file.name}" ao contrato ${contract.codigo || contract.id}`,
    );
    onNotify(`Arquivo "${file.name}" anexado ao contrato.`, true);
  };

  const handleUnlinkDoc = (contract: Contract, docId: string) => {
    const doc = state.d.find((d) => d.id === docId);
    onUpdateState(
      (prev) => ({
        ...prev,
        d: prev.d.map((item) =>
          item.id === docId && item.contractId === contract.id
            ? { ...item, contractId: undefined }
            : item,
        ),
      }),
      `Desvinculou documento "${doc?.nome || docId}" do contrato ${contract.codigo || contract.id}`,
    );
    onNotify('Documento desvinculado do contrato.', true);
  };

  const handleExportContractsCsv = async () => {
    if (!enrichedContracts.length) {
      onNotify('Não há contratos listados para exportar.');
      return;
    }
    const csv = buildContractsCsv(
      enrichedContracts.map((x) => x.m),
      state.c,
      state.pl,
      state.l,
      today,
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    await triggerDownload(`planos-e-contratos-${today}.csv`, blob);
    onNotify(`CSV exportado com ${enrichedContracts.length} contrato(s).`, true);
  };

  const adjustPreviewValue = useMemo(() => {
    if (!adjustTarget) return null;
    const pct = Number(adjPercent);
    if (!Number.isFinite(pct)) return null;
    const next = roundCurrency(adjustTarget.valor * (1 + pct / 100));
    if (next <= 0) return null;
    return {
      previous: roundCurrency(adjustTarget.valor),
      next,
      diff: roundCurrency(next - adjustTarget.valor),
      futureCount: state.l.filter((l) =>
        isFutureUntouchedInstallment(l, adjustTarget.id, today),
      ).length,
    };
  }, [adjustTarget, adjPercent, state.l, today]);

  const expiringTotalCount = overview.expiredCount + overview.expiringSoonCount;
  const hasContractFilters = Boolean(ctCodeFilter.trim() || ctQuery.trim() || ctPlanFilter || ctSitFilter);
  const nextContractCodePreview = useMemo(() => generateNextContractCode(state.m), [state.m]);

  const detailContract = useMemo(
    () => (detailContractId ? state.m.find((item) => item.id === detailContractId) || null : null),
    [state.m, detailContractId],
  );
  const detailContractParcels = useMemo(
    () => (detailContract ? state.l.filter((l) => l.mid === detailContract.id) : []),
    [detailContract, state.l],
  );
  const detailContractPlan = useMemo(
    () => (detailContract ? state.pl.find((p) => p.id === detailContract.pl) : undefined),
    [detailContract, state.pl],
  );

  return (
    <div className="space-y-4">
      {/* Top Quick Search Bar — Exclusively by Auto-Generated Unique Code */}
      <section
        aria-label="Busca rápida de contratos por código único"
        className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] px-3.5 py-2.5 flex flex-wrap items-center gap-3"
      >
        <div className="flex items-center gap-2 shrink-0">
          <Hash className="h-4 w-4 text-[#8A6512] dark:text-[#E5BD59]" aria-hidden="true" />
          <span className="text-xs font-extrabold tracking-tight text-[#0A1D3B] dark:text-[#F1F5FB]">
            Busca rápida por código
          </span>
        </div>
        <div className="relative flex-1 min-w-[220px]">
          <input
            type="search"
            data-testid="contracts-quick-code-search"
            aria-label="Filtrar contratos exclusivamente pelo código único gerado automaticamente"
            value={ctCodeFilter}
            onChange={(e) => setCtCodeFilter(e.target.value)}
            placeholder="Digite o código único (ex.: CTR-0001, CLI-0001 ou 0001)..."
            className="w-full rounded-lg border border-[#DCE5F2] dark:border-[#1E3458] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-1.5 text-xs font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB] placeholder:font-sans placeholder:text-[#6B7E99] dark:placeholder:text-[#7F95B5] focus:outline-none focus:border-[#0B1F40] dark:focus:border-[#D4A437]"
          />
        </div>
        <div className="flex items-center gap-2.5 shrink-0 text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
          {ctCodeFilter.trim() ? (
            <>
              <span data-testid="contracts-quick-code-count">
                <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">
                  {enrichedContracts.length}
                </strong>{' '}
                de {scopedContracts.length} contrato(s)
              </span>
              <button
                type="button"
                data-testid="contracts-quick-code-clear"
                onClick={() => setCtCodeFilter('')}
                className="font-sans font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
              >
                Limpar código
              </button>
            </>
          ) : (
            <span className="font-sans hidden md:inline">
              Filtro exclusivo por código único · clique em uma linha para ver detalhes
            </span>
          )}
        </div>
      </section>

      {/* Compact Executive Summary Strip */}
      <section
        data-testid="plans-kpi-summary"
        aria-label="Resumo de Planos e Contratos"
        className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] grid grid-cols-2 xl:grid-cols-4 divide-y xl:divide-y-0 divide-x divide-[#E3EAF4] dark:divide-[#1B3050]"
      >
        <div className="px-4 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
            MRR Ativo
          </div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="font-display text-lg font-extrabold font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
              {brl(overview.mrrTotal)}
            </span>
            <span className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
              ARR {brl(overview.arrProjected)}
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
            Contratos Ativos
          </div>
          <div className="mt-0.5 flex items-baseline gap-2 flex-wrap">
            <span className="font-display text-lg font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
              {overview.activeContractsCount}
            </span>
            <span className="text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
              Ticket {brl(overview.averageTicket)} · {overview.adimplenciaPct}% em dia
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
            Planos Ativos
          </div>
          <div className="mt-0.5 flex items-baseline gap-2 flex-wrap">
            <span className="font-display text-lg font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
              {overview.activePlansCount}
            </span>
            <span className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] truncate">
              {overview.totalTiersCount} faixa(s)
              {overview.topPlanName ? ` · Líder: ${overview.topPlanName}` : ''}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            setCtSitFilter((prev) => (prev === 'expirando' ? '' : 'expirando'))
          }
          data-testid="plans-kpi-expiring-toggle"
          className={`px-4 py-3 text-left transition cursor-pointer ${
            ctSitFilter === 'expirando'
              ? 'bg-[#FFFBEB] dark:bg-[#2A2210]/55'
              : 'hover:bg-[#F8FAFD] dark:hover:bg-[#132440]/50'
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE] flex items-center justify-between gap-1">
            <span>Expirando (≤30d)</span>
            {expiringTotalCount > 0 && (
              <span className="text-[10px] font-bold text-[#8A6512] dark:text-[#E5BD59]">
                {ctSitFilter === 'expirando' ? 'Ver todos' : 'Filtrar'}
              </span>
            )}
          </div>
          <div className="mt-0.5 flex items-baseline gap-2 flex-wrap">
            <span
              className={`font-display text-lg font-extrabold font-mono-num ${
                overview.expiredCount > 0
                  ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                  : overview.expiringSoonCount > 0
                    ? 'text-[#B45309] dark:text-[#FBBF24]'
                    : 'text-[#0E7A4F] dark:text-[#4CC38A]'
              }`}
            >
              {expiringTotalCount}
            </span>
            <span className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
              {expiringTotalCount === 0
                ? 'Vigências em dia'
                : `${overview.expiredCount} vencido(s) · ${overview.expiringSoonCount} a vencer`}
            </span>
          </div>
        </button>
      </section>

      {/* Summarized Plan Catalog Strip (expandable for full catalog editing) */}
      <section
        data-testid="plans-catalog-section"
        className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden"
      >
        <div className="px-4 py-2.5 border-b border-[#E3EAF4] dark:border-[#1B3050] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-display text-sm font-extrabold tracking-tight text-[#0A1D3B] dark:text-[#F1F5FB]">
              Catálogo de Planos ({overview.activePlansCount})
            </h2>
            <span className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] hidden sm:inline">
              · Alterações no catálogo aplicam-se apenas a novas contratações e preservam contratos já assinados
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="plans-toggle-catalog-btn"
              onClick={() => setCatalogExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#1B3050] bg-[#F4F7FC] dark:bg-[#091529] px-2.5 py-1 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
            >
              {catalogExpanded ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  Resumir planos
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  Gerenciar catálogo
                </>
              )}
            </button>
            <button
              type="button"
              data-testid="plans-new-plan-btn"
              onClick={() => openPlanDialog()}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#111F36] px-2.5 py-1 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Novo plano
            </button>
          </div>
        </div>

        <div className="px-4 py-2 border-b border-[#E3EAF4] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529]/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#0E7A4F] dark:text-[#4CC38A] shrink-0" aria-hidden="true" />
            A contratação automática e a gestão individual de contratos ficam centralizadas em <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">Clientes → Plano e Contratos</strong>.
          </span>
          <span className="font-semibold text-[#5A6D88] dark:text-[#8FA4C2]">
            Contratos já assinados permanecem protegidos contra alterações retroativas.
          </span>
        </div>

        {!catalogExpanded ? (
          /* Compact 1-row summarized plan bar */
          <div className="px-4 py-2.5">
            {visiblePlans.length === 0 ? (
              <div className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] py-1">
                Nenhum plano ativo. Clique em “Novo plano” para cadastrar.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {visiblePlans.map((p) => {
                  const pm = overview.planMetrics[p.id];
                  const activePlanFilter = ctPlanFilter === p.id;
                  const preview = getPlanServicePreview(p, 2);
                  return (
                    <div
                      key={p.id}
                      data-testid={`plan-summary-chip-${p.id}`}
                      className={`rounded-lg border px-3 py-2 flex items-start justify-between gap-2 transition ${
                        activePlanFilter
                          ? 'border-[#0B1F40] dark:border-[#D4A437] bg-[#F4F7FC] dark:bg-[#132440]'
                          : 'border-[#E3EAF4] dark:border-[#1B3050] bg-[#FAFBFD] dark:bg-[#091529]/70'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setCtPlanFilter((prev) => (prev === p.id ? '' : p.id))
                        }
                        title={`Filtrar contratos do plano ${p.nome}`}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                            {p.nome}
                          </span>
                          {p.destaque && (
                            <Star
                              className="h-3 w-3 text-[#C9A23A] fill-current shrink-0"
                              aria-label="Recomendado"
                            />
                          )}
                        </div>
                        <div className="text-[11px] font-medium text-[#0F766E] dark:text-[#5EEAD4] truncate">
                          {preview.headline}
                        </div>
                        <div className="mt-0.5 text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE] whitespace-nowrap">
                          {pm?.minPrice != null ? `${brl(pm.minPrice)}+` : 'Sob proposta'} ·{' '}
                          {pm?.contractsCount || 0} ct.
                        </div>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
                        <button
                          type="button"
                          onClick={() => openCreateContractDialog(p.id)}
                          title={`Contratar plano ${p.nome}`}
                          className="rounded-md bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2 py-1 text-[10.5px] font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
                        >
                          + Novo
                        </button>
                        <button
                          type="button"
                          onClick={() => openPlanDialog(p)}
                          aria-label={`Editar plano ${p.nome}`}
                          title="Editar plano"
                          className="p-1 rounded-md text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Expanded full Plan Catalog editor (Cards or Comparativo) */
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Filtrar status dos planos"
                className="inline-flex rounded-lg border border-[#D8E1EE] dark:border-[#1B3050] bg-[#F4F7FC] dark:bg-[#091529] p-0.5 text-xs"
              >
                {(
                  [
                    ['ativo', `Ativos (${overview.activePlansCount})`],
                    ['todos', `Todos (${state.pl.length})`],
                    ['arquivado', `Arquivados (${overview.archivedPlansCount})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPlanStatusFilter(id)}
                    className={`rounded-md px-2.5 py-1 font-bold transition cursor-pointer whitespace-nowrap ${
                      planStatusFilter === id
                        ? 'bg-white dark:bg-[#172A49] text-[#0A1D3B] dark:text-[#F1F5FB] shadow-xs'
                        : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div
                role="group"
                aria-label="Modo de exibição dos planos"
                className="inline-flex rounded-lg border border-[#D8E1EE] dark:border-[#1B3050] bg-[#F4F7FC] dark:bg-[#091529] p-0.5 text-xs"
              >
                <button
                  type="button"
                  data-testid="plans-view-cards-btn"
                  onClick={() => setCatalogView('cards')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-bold transition cursor-pointer ${
                    catalogView === 'cards'
                      ? 'bg-white dark:bg-[#172A49] text-[#0A1D3B] dark:text-[#F1F5FB] shadow-xs'
                      : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                  Cards
                </button>
                <button
                  type="button"
                  data-testid="plans-view-compare-btn"
                  onClick={() => setCatalogView('compare')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-bold transition cursor-pointer ${
                    catalogView === 'compare'
                      ? 'bg-white dark:bg-[#172A49] text-[#0A1D3B] dark:text-[#F1F5FB] shadow-xs'
                      : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                  }`}
                >
                  <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Comparativo
                </button>
              </div>
            </div>

            {visiblePlans.length === 0 ? (
              <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] p-6 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                {planStatusFilter === 'arquivado'
                  ? 'Nenhum plano arquivado no momento.'
                  : 'Nenhum plano cadastrado. Clique em “Novo plano” para montar seu catálogo.'}
              </div>
            ) : catalogView === 'cards' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
                {visiblePlans.map((p) => {
                  const pm = overview.planMetrics[p.id];
                  const isArchived = p.status === 'arquivado';
                  const cycleLabel = PLAN_BILLING_CYCLE_LABELS[p.periodicidade || 'mensal'];
                  const indexLabel = PLAN_ADJUSTMENT_INDEX_LABELS[p.reajusteIndice || 'IPCA'];
                  const preview = getPlanServicePreview(p, 3);
                  const isHighlighted = Boolean(p.destaque) && !isArchived;

                  return (
                    <article
                      key={p.id}
                      data-testid={`plan-card-${p.id}`}
                      className={`rounded-xl border bg-white dark:bg-[#0B182E] flex flex-col justify-between transition overflow-hidden ${
                        isHighlighted
                          ? 'border-[#0F766E] dark:border-[#2DD4BF]/70 border-t-2'
                          : 'border-[#D8E1EE] dark:border-[#1B3050]'
                      } ${isArchived ? 'opacity-75' : ''}`}
                    >
                      <div className="p-4 space-y-3">
                        {/* Header: Name + Concise Differentiator */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-display text-[15px] font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] leading-tight">
                              {p.nome}
                            </h3>
                            {isHighlighted ? (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-[#0F766E] dark:text-[#5EEAD4] shrink-0">
                                <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                                Recomendado
                              </span>
                            ) : isArchived ? (
                              <span className="text-[10px] font-bold text-[#64748B]">Arquivado</span>
                            ) : null}
                          </div>
                          <p
                            data-testid={`plan-card-headline-${p.id}`}
                            className="text-xs font-semibold text-[#0F766E] dark:text-[#5EEAD4] leading-snug"
                          >
                            {preview.headline}
                          </p>
                          <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
                            {p.publicoAlvo || 'Empresarial'} · {cycleLabel} · {indexLabel}
                          </div>
                        </div>

                        {/* Starting Price + Compact Tiers */}
                        <div className="pt-2.5 border-t border-[#E6ECF5] dark:border-[#1B3050] space-y-1.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[#5A6D88] dark:text-[#8FA4C2]">
                              A partir de
                            </span>
                            <span className="font-display text-base font-extrabold font-mono-num tabular-nums text-[#0A1D3B] dark:text-[#F1F5FB]">
                              {pm?.minPrice != null ? brl(pm.minPrice) : 'Sob proposta'}
                              {pm?.minPrice != null && (
                                <span className="text-[10.5px] font-sans font-semibold text-[#5A6D88] dark:text-[#8FA4C2]">
                                  /mês
                                </span>
                              )}
                            </span>
                          </div>

                          <div className="space-y-1 pt-0.5">
                            {p.precos.map((tier) => (
                              <div
                                key={tier.id}
                                className="group flex items-center justify-between gap-2 text-[11.5px] py-0.5 rounded px-1 -mx-1 hover:bg-[#F4F7FC] dark:hover:bg-[#132440]/70"
                              >
                                <span className="text-[#4A5E7A] dark:text-[#B3C3DA] truncate">
                                  {tier.r}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <strong className="font-mono-num tabular-nums text-[#0A1D3B] dark:text-[#F1F5FB]">
                                    {brl(tier.valor)}
                                  </strong>
                                  <button
                                    type="button"
                                    aria-label={`Editar faixa ${tier.r}`}
                                    onClick={() => openTierDialog(p, tier)}
                                    className="opacity-60 group-hover:opacity-100 text-[#5A6D88] hover:text-[#0A1D3B] dark:hover:text-white cursor-pointer"
                                  >
                                    <Pencil className="h-2.5 w-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Excluir faixa ${tier.r}`}
                                    onClick={() => {
                                      if (!canDelete)
                                        return onNotify('Seu perfil não permite excluir registros.');
                                      setDeleteTarget({
                                        label: `Excluir a faixa "${tier.r}" do plano ${p.nome}?`,
                                        onConfirm: () => {
                                          onUpdateState((prev) => ({
                                            ...prev,
                                            pl: prev.pl.map((pl) =>
                                              pl.id === p.id
                                                ? {
                                                    ...pl,
                                                    precos: pl.precos.filter((x) => x.id !== tier.id),
                                                  }
                                                : pl,
                                            ),
                                          }));
                                          setDeleteTarget(null);
                                          onNotify('Faixa de preço removida.', true);
                                        },
                                      });
                                    }}
                                    className="opacity-60 group-hover:opacity-100 text-[#5A6D88] hover:text-[#B03A2E] cursor-pointer"
                                  >
                                    <X className="h-2.5 w-2.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() => openTierDialog(p)}
                              className="inline-flex items-center gap-1 pt-0.5 text-[11px] font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                              Nova faixa
                            </button>
                          </div>
                        </div>

                        {/* Concise Service Preview (max 3 clean bullets, zero bloat) */}
                        {preview.items.length > 0 && (
                          <div className="pt-2.5 border-t border-[#E6ECF5] dark:border-[#1B3050] space-y-1.5">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-[#5A6D88] dark:text-[#8FA4C2]">
                              Mostra de serviços
                            </div>
                            <ul className="space-y-1">
                              {preview.items.map((item, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-start gap-1.5 text-[11.5px] leading-snug text-[#253650] dark:text-[#D1DCEE]"
                                >
                                  <Check
                                    className="h-3.5 w-3.5 text-[#0E7A4F] dark:text-[#4CC38A] shrink-0 mt-0.5"
                                    aria-hidden="true"
                                  />
                                  <span>{item}</span>
                                </li>
                              ))}
                              {preview.extraCount > 0 && (
                                <li className="text-[10.5px] font-semibold text-[#5A6D88] dark:text-[#8FA4C2] pl-5">
                                  +{preview.extraCount} serviço(s) no escopo
                                </li>
                              )}
                            </ul>
                          </div>
                        )}
                      </div>

                      <div className="px-3.5 py-2.5 border-t border-[#E6ECF5] dark:border-[#1B3050] bg-[#FAFBFD] dark:bg-[#091529]/60 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE] truncate">
                            {pm?.contractsCount || 0} ct. · {brl(pm?.mrr || 0)}
                          </span>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              title="Editar plano"
                              aria-label={`Editar plano ${p.nome}`}
                              onClick={() => openPlanDialog(p)}
                              className="p-1 rounded-md text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Duplicar plano"
                              aria-label={`Duplicar plano ${p.nome}`}
                              onClick={() => handleDuplicatePlan(p)}
                              className="p-1 rounded-md text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white cursor-pointer"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            {!isArchived && (
                              <button
                                type="button"
                                title="Arquivar plano"
                                aria-label={`Arquivar plano ${p.nome}`}
                                onClick={() => handleToggleArchivePlan(p)}
                                className="p-1 rounded-md text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#B45309] cursor-pointer"
                              >
                                <Archive className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Excluir plano"
                              aria-label={`Excluir plano ${p.nome}`}
                              onClick={() => {
                                if (!canDelete)
                                  return onNotify('Seu perfil não permite excluir registros.');
                                if (state.m.some((m) => m.pl === p.id)) {
                                  onNotify(
                                    'Este plano possui contratos vinculados. Arquive o plano ou migre os contratos antes de excluir.',
                                  );
                                  return;
                                }
                                setDeleteTarget({
                                  label: `Excluir o plano "${p.nome}"?`,
                                  onConfirm: () => {
                                    onUpdateState(
                                      (prev) => ({
                                        ...prev,
                                        pl: prev.pl.filter((x) => x.id !== p.id),
                                      }),
                                      `Excluiu plano "${p.nome}"`,
                                    );
                                    setDeleteTarget(null);
                                    onNotify(`Plano "${p.nome}" excluído.`, true);
                                  },
                                });
                              }}
                              className="p-1 rounded-md text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#B03A2E] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {!isArchived ? (
                          <button
                            type="button"
                            onClick={() => openCreateContractDialog(p.id)}
                            className={`w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                              isHighlighted
                                ? 'bg-[#0F766E] text-white hover:brightness-110'
                                : 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] hover:brightness-110'
                            }`}
                          >
                            <FileSignature className="h-3.5 w-3.5" aria-hidden="true" />
                            Contratar plano
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleToggleArchivePlan(p)}
                            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D8E1EE] dark:border-[#1B3050] px-2.5 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:bg-white dark:hover:bg-[#132440] cursor-pointer"
                          >
                            <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                            Reativar plano
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div
                data-testid="plans-comparison-table"
                className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] overflow-x-auto"
              >
                <table className="w-full text-xs border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-[#F4F7FC] dark:bg-[#132440] text-left text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE] border-b border-[#D8E1EE] dark:border-[#1B3050]">
                      <th className="px-3.5 py-2.5">Plano</th>
                      <th className="px-3.5 py-2.5">Diferencial / Serviços</th>
                      <th className="px-3.5 py-2.5">Faixas</th>
                      <th className="px-3.5 py-2.5 text-right">Carteira / MRR</th>
                      <th className="px-3.5 py-2.5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                    {visiblePlans.map((p) => {
                      const pm = overview.planMetrics[p.id];
                      const isArchived = p.status === 'arquivado';
                      const preview = getPlanServicePreview(p, 2);
                      return (
                        <tr
                          key={p.id}
                          className="hover:bg-[#F8FAFD] dark:hover:bg-[#132440]/60"
                        >
                          <td className="px-3.5 py-2.5 align-top">
                            <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                              {p.nome}
                            </div>
                            <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
                              {PLAN_BILLING_CYCLE_LABELS[p.periodicidade || 'mensal']} ·{' '}
                              {PLAN_ADJUSTMENT_INDEX_LABELS[p.reajusteIndice || 'IPCA']}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 align-top">
                            <div className="font-semibold text-[#0F766E] dark:text-[#5EEAD4]">
                              {preview.headline}
                            </div>
                            {preview.items.length > 0 && (
                              <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                                {preview.items.join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono-num align-top">
                            {p.precos.length
                              ? p.precos.map((t) => `${t.r}: ${brl(t.valor)}`).join(' · ')
                              : 'Sob proposta'}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono-num whitespace-nowrap align-top">
                            {pm?.contractsCount || 0} ct. · <strong>{brl(pm?.mrr || 0)}</strong>
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-2 align-top">
                            {!isArchived && (
                              <button
                                type="button"
                                onClick={() => openCreateContractDialog(p.id)}
                                className="font-extrabold text-[#0B1F40] dark:text-[#E5BD59] hover:underline cursor-pointer"
                              >
                                Contratar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openPlanDialog(p)}
                              className="font-bold text-[#4A5E7A] dark:text-[#9DB2CE] hover:underline cursor-pointer"
                            >
                              Editar
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Preserved Orphan Contracts (contracts without a linked client) */}
      {orphanContracts.length > 0 && !activeClientId && (
        <section
          data-testid="orphan-contracts-section"
          aria-label="Contratos preservados sem cliente vinculado"
          className="rounded-xl border border-[#D97706]/45 dark:border-[#D4A437]/45 bg-[#FFFBEB]/80 dark:bg-[#1C1A12] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#B45309] dark:text-[#FBBF24]">
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                Contratos preservados sem cliente vinculado ({orphanContracts.length})
              </div>
              <p className="text-xs text-[#4A5E7A] dark:text-[#CBD7E8] mt-0.5">
                Nenhum registro legado foi excluído. Associe cada contrato abaixo a um cliente cadastrado para integrá-lo à guia Plano e Contratos.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {orphanContracts.map((ct) => {
              const planDisplay = resolveContractPlanDisplay(ct, state.pl);
              const selectedCli = orphanClientTarget[ct.id] || state.c[0]?.id || '';
              return (
                <div
                  key={ct.id}
                  data-testid={`orphan-contract-row-${ct.id}`}
                  className="rounded-lg border border-[#E5D29A] dark:border-[#3A311A] bg-white dark:bg-[#0D1B33] px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {ct.codigo && (
                        <span className="font-mono-num font-extrabold text-[#8A6512] dark:text-[#E5BD59]">
                          {ct.codigo}
                        </span>
                      )}
                      <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">{planDisplay.planNome}</strong>
                      <span className="font-mono-num font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                        {brl(ct.valor)}/mês
                      </span>
                    </div>
                    <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2] mt-0.5">
                      {ct.desc} · Venc. dia {ct.dia}
                      {ct.criadoEm ? ` · Criado em ${formatDate(ct.criadoEm)}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label={`Selecionar cliente para o contrato ${ct.codigo || ct.id}`}
                      value={selectedCli}
                      onChange={(e) =>
                        setOrphanClientTarget((prev) => ({ ...prev, [ct.id]: e.target.value }))
                      }
                      className="rounded-lg border border-[#DCE5F2] dark:border-[#1E3458] bg-[#F4F7FC] dark:bg-[#091529] px-2.5 py-1.5 text-xs text-[#0A1D3B] dark:text-[#F1F5FB]"
                    >
                      {state.c.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.codigo ? `${c.codigo} · ` : ''}{c.nome}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      data-testid={`associate-orphan-btn-${ct.id}`}
                      onClick={() => handleAssociateOrphan(ct)}
                      disabled={!state.c.length}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer disabled:opacity-50"
                    >
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Associar ao cliente
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Contracts Table Section — Consolidated APEX Portfolio with Direct Jump into Client Workspace */}
      <section data-testid="plans-contracts-section" className="space-y-3">
        <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-extrabold tracking-tight text-[#0A1D3B] dark:text-[#F1F5FB]">
                Carteira Consolidada de Contratos ({enrichedContracts.length})
              </h2>
              <span className="text-xs font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                · Total ativo{' '}
                <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">
                  {brl(
                    sumValues(
                      enrichedContracts
                        .filter(
                          (x) =>
                            x.effectiveStatus !== 'suspenso' &&
                            x.effectiveStatus !== 'cancelado',
                        )
                        .map((x) => x.m),
                    ),
                  )}
                </strong>
                /mês
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="contracts-export-csv-btn"
                onClick={handleExportContractsCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] text-[#0A1D3B] dark:text-[#F1F5FB] px-3 py-1.5 text-xs font-bold hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                CSV
              </button>
              <button
                type="button"
                data-testid="plans-new-contract-btn"
                onClick={() => openCreateContractDialog()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Novo contrato
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Buscar cliente ou plano"
              value={ctQuery}
              onChange={(e) => setCtQuery(e.target.value)}
              placeholder="Buscar cliente, código ou plano..."
              className="flex-1 min-w-[200px] rounded-lg border border-[#DCE5F2] dark:border-[#1E3458] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-1.5 text-xs text-[#0A1D3B] dark:text-[#F1F5FB]"
            />

            <select
              aria-label="Filtrar por plano"
              value={ctPlanFilter}
              onChange={(e) => setCtPlanFilter(e.target.value)}
              className="rounded-lg border border-[#DCE5F2] dark:border-[#1E3458] bg-[#F4F7FC] dark:bg-[#091529] px-2.5 py-1.5 text-xs text-[#0A1D3B] dark:text-[#F1F5FB]"
            >
              <option value="">Todos os planos</option>
              {state.pl.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por situação"
              value={ctSitFilter}
              onChange={(e) => setCtSitFilter(e.target.value)}
              className="rounded-lg border border-[#DCE5F2] dark:border-[#1E3458] bg-[#F4F7FC] dark:bg-[#091529] px-2.5 py-1.5 text-xs text-[#0A1D3B] dark:text-[#F1F5FB]"
            >
              <option value="">Todas situações</option>
              <option value="ativo">Ativos</option>
              <option value="pendente">Pendentes</option>
              <option value="vencido">Vencidos</option>
              <option value="expirando">Expirando / Vencidos (≤30d)</option>
              <option value="atraso">Parcela em atraso</option>
              <option value="dia">Em dia</option>
              <option value="quit">Quitados</option>
              <option value="suspenso">Suspensos</option>
              <option value="cancelado">Cancelados</option>
            </select>

            <select
              aria-label="Ordenar contratos"
              value={ctSort}
              onChange={(e) => setCtSort(e.target.value)}
              className="rounded-lg border border-[#DCE5F2] dark:border-[#1E3458] bg-[#F4F7FC] dark:bg-[#091529] px-2.5 py-1.5 text-xs text-[#0A1D3B] dark:text-[#F1F5FB]"
            >
              <option value="exp">Expiração mais próxima</option>
              <option value="cli">Cliente (A–Z)</option>
              <option value="codigo">Código (CTR)</option>
              <option value="valor">Maior valor</option>
              <option value="venc">Próximo vencimento</option>
            </select>

            {hasContractFilters && (
              <button
                type="button"
                onClick={() => {
                  setCtCodeFilter('');
                  setCtQuery('');
                  setCtPlanFilter('');
                  setCtSitFilter('');
                }}
                className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer whitespace-nowrap"
              >
                Limpar
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-x-auto">
          {enrichedContracts.length ? (
            <table className="w-full text-sm border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-[#F4F7FC] dark:bg-[#132440] text-left text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE] border-b border-[#D8E1EE] dark:border-[#1B3050]">
                  <th className="px-4 py-2.5">Cliente & Vigência</th>
                  <th className="px-3.5 py-2.5">Plano</th>
                  <th className="px-3.5 py-2.5 text-right">Mensalidade</th>
                  <th className="px-3.5 py-2.5">Parcelas / Próx. Venc.</th>
                  <th className="px-3.5 py-2.5">Assinatura</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                {enrichedContracts.map(
                  ({
                    m,
                    hasLinkedClient,
                    clientCode,
                    clientName,
                    parcels,
                    paidCount,
                    nextParcel,
                    overdueCount,
                    planDisplay,
                    effectiveStatus,
                    expiration,
                  }) => {
                    const isExpired =
                      expiration.daysRemaining !== null && expiration.daysRemaining < 0;
                    const isExpiringSoon =
                      expiration.daysRemaining !== null &&
                      expiration.daysRemaining >= 0 &&
                      expiration.daysRemaining <= 30;
                    const needsRenewalAlert =
                      effectiveStatus !== 'cancelado' && (isExpired || isExpiringSoon);
                    const sig = m.assinaturaDigital;
                    const isSigned = sig?.status === 'assinado';
                    const isRequested = sig?.status === 'pendente_assinatura';
                    const isInactive =
                      effectiveStatus === 'suspenso' || effectiveStatus === 'cancelado';
                    const statusMeta = CONTRACT_STATUS_META[effectiveStatus];

                    const expirationLabel =
                      expiration.daysRemaining === null
                        ? null
                        : isExpired
                          ? `Expirado há ${Math.abs(expiration.daysRemaining)}d`
                          : expiration.daysRemaining === 0
                            ? 'Expira hoje'
                            : expiration.daysRemaining === 1
                              ? 'Expira amanhã'
                              : `Expira em ${expiration.daysRemaining}d`;

                    return (
                      <tr
                        key={m.id}
                        data-testid={`contract-row-${m.id}`}
                        data-expiring={needsRenewalAlert ? 'true' : undefined}
                        onClick={() => setDetailContractId(m.id)}
                        className={`transition cursor-pointer ${
                          isExpired && !isInactive
                            ? 'bg-rose-50/55 dark:bg-rose-950/20 hover:bg-rose-50/90 dark:hover:bg-rose-950/30'
                            : isExpiringSoon && !isInactive
                              ? 'bg-amber-50/55 dark:bg-amber-950/20 hover:bg-amber-50/90 dark:hover:bg-amber-950/30'
                              : 'hover:bg-[#F8FAFD] dark:hover:bg-[#132440]/60'
                        } ${isInactive ? 'opacity-70' : ''}`}
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            {m.codigo && (
                              <span
                                data-testid={`contract-code-${m.id}`}
                                className="font-mono-num text-[11px] font-extrabold text-[#8A6512] dark:text-[#E5BD59]"
                              >
                                {m.codigo}
                              </span>
                            )}
                            {clientCode && (
                              <span
                                data-testid={`contract-client-code-${m.id}`}
                                className="font-mono-num text-[11px] font-semibold text-[#5A6D88] dark:text-[#8FA4C2]"
                              >
                                {m.codigo ? `· ${clientCode}` : clientCode}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (hasLinkedClient && onOpenClientContracts) {
                                  onOpenClientContracts(m.cli);
                                } else {
                                  setDetailContractId(m.id);
                                }
                              }}
                              className="font-bold text-left text-[#0A1D3B] dark:text-[#F1F5FB] hover:text-[#8A6512] dark:hover:text-[#E5BD59] hover:underline cursor-pointer"
                            >
                              {clientName}
                            </button>
                            {effectiveStatus !== 'ativo' && (
                              <StatusLabel tone={statusMeta.tone} label={statusMeta.label} />
                            )}
                          </div>

                          {/* Inline expiration status directly on the client's own row */}
                          {needsRenewalAlert && expirationLabel ? (
                            <div
                              data-testid={`contract-inline-expiration-${m.id}`}
                              className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]"
                            >
                              <span
                                className={`inline-flex items-center gap-1 font-extrabold ${
                                  isExpired
                                    ? 'text-[#B03A2E] dark:text-[#F87171]'
                                    : 'text-[#B45309] dark:text-[#FBBF24]'
                                }`}
                              >
                                {isExpired ? (
                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                ) : (
                                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                )}
                                {expirationLabel}
                                {expiration.expirationDate
                                  ? ` (${formatDate(expiration.expirationDate)})`
                                  : ''}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRenewContract(m, 12);
                                }}
                                className="inline-flex items-center gap-1 rounded-md bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2 py-0.5 text-[10px] font-extrabold hover:brightness-110 transition cursor-pointer"
                              >
                                <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
                                Renovar +12m
                              </button>
                            </div>
                          ) : expiration.expirationDate ? (
                            <div className="mt-0.5 text-[11px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
                              Vigência até {formatDate(expiration.expirationDate)}
                            </div>
                          ) : null}
                        </td>

                        <td className="px-3.5 py-2.5">
                          <div className="font-semibold text-xs text-[#0A1D3B] dark:text-[#F1F5FB]">
                            {planDisplay.planNome || '—'}
                          </div>
                          <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
                            Dia {m.dia} · {m.formaPagamento || 'Padrão'}
                            {m.reajusteIndice
                              ? ` · ${PLAN_ADJUSTMENT_INDEX_LABELS[m.reajusteIndice]}`
                              : ''}
                          </div>
                        </td>

                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <div className="font-mono-num font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                            {brl(m.valor)}
                          </div>
                          {m.ultimoReajusteEm && (
                            <div className="text-[10px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
                              Reaj. {formatDate(m.ultimoReajusteEm)}
                            </div>
                          )}
                        </td>

                        <td className="px-3.5 py-2.5 whitespace-nowrap text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                              {paidCount}/{parcels.length}
                            </span>
                            <span className="text-[#5A6D88] dark:text-[#8FA4C2] font-mono-num">
                              · {nextParcel ? formatDate(nextParcel.venc) : 'Quitado'}
                            </span>
                          </div>
                          {overdueCount > 0 && (
                            <div className="mt-0.5">
                              <StatusLabel tone="danger" label={`${overdueCount} em atraso`} />
                            </div>
                          )}
                        </td>

                        <td
                          className="px-3.5 py-2.5 whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isSigned && sig ? (
                            <div className="space-y-0.5">
                              <StatusLabel tone="success" label="Assinado" showCheck />
                              <div className="text-[10px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                                {formatSignatureTimestampBr(sig.assinadoEmIso)}
                                {onOpenSignatureAudit && (
                                  <>
                                    {' '}·{' '}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenSignatureAudit(m);
                                      }}
                                      className="font-sans font-bold text-[#0E7A4F] dark:text-[#5AD3A0] hover:underline cursor-pointer"
                                    >
                                      Auditoria
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          ) : isRequested && sig ? (
                            <div className="space-y-0.5">
                              <StatusLabel tone="warning" label="Solicitada" />
                              {(onOpenCertSignature || onCompleteSignature) && (
                                <div className="flex items-center gap-2 text-[11px]">
                                  {onOpenCertSignature && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenCertSignature(m);
                                      }}
                                      className="font-bold text-[#0E7A6D] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                                    >
                                      A1/A3
                                    </button>
                                  )}
                                  {onCompleteSignature && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onCompleteSignature(m);
                                      }}
                                      className="font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer"
                                    >
                                      Assinar
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <StatusLabel tone="neutral" label="Pendente" />
                              {(onRequestSignature || onOpenCertSignature || onCompleteSignature) && (
                                <div className="flex items-center gap-2 text-[11px]">
                                  {onRequestSignature && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onRequestSignature(m);
                                      }}
                                      className="font-bold text-[#0B4A58] dark:text-[#58C4DC] hover:underline cursor-pointer"
                                    >
                                      Solicitar
                                    </button>
                                  )}
                                  {onOpenCertSignature && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenCertSignature(m);
                                      }}
                                      className="font-bold text-[#0E7A6D] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                                    >
                                      A1/A3
                                    </button>
                                  )}
                                  {onCompleteSignature && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onCompleteSignature(m);
                                      }}
                                      className="font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer"
                                    >
                                      Assinar
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        <td
                          className="px-4 py-2.5 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex flex-wrap justify-end items-center gap-x-2.5 gap-y-1 max-w-[260px] text-xs">
                            {hasLinkedClient && onOpenClientContracts && (
                              <button
                                type="button"
                                data-testid={`contract-open-in-client-${m.id}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenClientContracts(m.cli);
                                }}
                                className="inline-flex items-center gap-1 rounded-md bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2.5 py-1 text-[11px] font-extrabold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
                              >
                                Gerenciar no Cliente
                                <ArrowRight className="h-3 w-3" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectContractParcels(m.id);
                              }}
                              className="font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                            >
                              Parcelas
                            </button>
                            <button
                              type="button"
                              data-testid={`contract-edit-btn-${m.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditContractDialog(m);
                              }}
                              className="font-bold text-[#0A1D3B] dark:text-[#CBD7E8] hover:underline cursor-pointer"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              data-testid={`contract-adjust-btn-${m.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openAdjustDialog(m);
                              }}
                              className="inline-flex items-center gap-0.5 font-bold text-[#2E5BBA] dark:text-[#7FA8FF] hover:underline cursor-pointer"
                            >
                              <Percent className="h-3 w-3" aria-hidden="true" />
                              Reaj.
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setVigenciaTarget(m);
                                setVigenciaFim(m.fim || expiration.expirationDate || '');
                              }}
                              className="font-bold text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white hover:underline cursor-pointer"
                            >
                              Vigência
                            </button>
                            {!needsRenewalAlert && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRenewContract(m, 12);
                                }}
                                className="inline-flex items-center gap-0.5 font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                              >
                                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                                +12m
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!canDelete)
                                  return onNotify('Seu perfil não permite excluir registros.');
                                setDeleteTarget({
                                  label: `Excluir o contrato de ${clientName}? As parcelas não pagas serão removidas.`,
                                  onConfirm: () => {
                                    onUpdateState(
                                      (prev) => ({
                                        ...prev,
                                        l: prev.l
                                          .filter(
                                            (l) => l.mid !== m.id || getEntryPaidAmount(l) > 0,
                                          )
                                          .map((l) =>
                                            l.mid === m.id ? { ...l, mid: undefined } : l,
                                          ),
                                        m: prev.m.filter((x) => x.id !== m.id),
                                      }),
                                      `Excluiu contrato ${m.codigo ? `${m.codigo} · ` : ''}${clientCode ? `${clientCode} · ` : ''}${clientName}`,
                                    );
                                    if (detailContractId === m.id) setDetailContractId(null);
                                    setDeleteTarget(null);
                                    onNotify('Contrato excluído.', true);
                                  },
                                });
                              }}
                              className="font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer"
                            >
                              Excluir
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  },
                )}
              </tbody>
            </table>
          ) : (
            <div className="p-8 text-center text-sm text-[#4A5E7A] dark:text-[#9DB2CE]">
              {scopedContracts.length
                ? 'Nenhum contrato encontrado com esses filtros.'
                : 'Nenhum contrato cadastrado ainda. Clique em “Novo contrato” ou “+ Contrato” em um plano acima.'}
            </div>
          )}
        </div>
      </section>

      {/* Plan Create/Edit Modal */}
      <Modal
        open={planModal.open}
        title={planModal.editing ? `Editar plano — ${planModal.editing.nome}` : 'Novo plano'}
        onClose={() => setPlanModal({ open: false })}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSavePlan} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold">
              Nome do plano *
              <input
                type="text"
                required
                data-testid="plan-modal-name"
                value={pNome}
                onChange={(e) => setPNome(e.target.value)}
                placeholder="Ex.: Crescimento, Enterprise"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-bold">
              Público-alvo
              <input
                type="text"
                data-testid="plan-modal-audience"
                value={pPublico}
                onChange={(e) => setPPublico(e.target.value)}
                placeholder="Ex.: Empresas do Simples Nacional"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold">
              Periodicidade
              <select
                value={pPeriodicidade}
                onChange={(e) => setPPeriodicidade(e.target.value as PlanBillingCycle)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {BILLING_CYCLES.map((cycle) => (
                  <option key={cycle} value={cycle}>
                    {PLAN_BILLING_CYCLE_LABELS[cycle]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-bold">
              Índice de reajuste
              <select
                value={pReajuste}
                onChange={(e) => setPReajuste(e.target.value as PlanAdjustmentIndex)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {ADJUSTMENT_INDICES.map((idx) => (
                  <option key={idx} value={idx}>
                    {PLAN_ADJUSTMENT_INDEX_LABELS[idx]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-bold">
              Status no catálogo
              <select
                value={pStatus}
                onChange={(e) => setPStatus(e.target.value as 'ativo' | 'arquivado')}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="ativo">Ativo</option>
                <option value="arquivado">Arquivado</option>
              </select>
            </label>
          </div>

          <label className="block text-xs font-bold">
            Resumo do plano
            <textarea
              rows={2}
              value={pDesc}
              onChange={(e) => setPDesc(e.target.value)}
              placeholder="Ex.: Contabilidade completa, gestão fiscal e acompanhamento mensal."
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <label className="block text-xs font-bold">
            Entregáveis e benefícios incluídos (um item por linha)
            <textarea
              rows={4}
              data-testid="plan-modal-benefits"
              value={pBeneficiosText}
              onChange={(e) => setPBeneficiosText(e.target.value)}
              placeholder={
                'Apuração fiscal e obrigações acessórias\nFolha de pagamento e eSocial\nDRE gerencial mensal e suporte consultivo'
              }
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] cursor-pointer">
            <input
              type="checkbox"
              checked={pDestaque}
              onChange={(e) => setPDestaque(e.target.checked)}
              className="rounded border-[#CBD5E1]"
            />
            Destacar como plano recomendado no catálogo
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPlanModal({ open: false })}
              className="px-4 py-2 text-sm font-bold rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="plan-modal-submit"
              className="px-4 py-2 text-sm font-bold rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] cursor-pointer"
            >
              Salvar plano
            </button>
          </div>
        </form>
      </Modal>

      {/* Plan Tier Modal */}
      <Modal
        open={tierModal.open}
        title={`${tierModal.editing ? 'Editar faixa de preço' : 'Nova faixa de preço'} — ${tierModal.plan?.nome || ''}`}
        onClose={() => setTierModal({ open: false })}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveTier} className="space-y-3">
          <label className="block text-xs font-bold">
            Descrição da faixa *
            <input
              type="text"
              required
              value={tLabel}
              onChange={(e) => setTLabel(e.target.value)}
              placeholder="Ex.: MEI, Simples Nacional ou Lucro Presumido"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>
          <label className="block text-xs font-bold">
            Valor mensal (R$) *
            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              value={tValor}
              onChange={(e) => setTValor(e.target.value)}
              placeholder="Ex.: 490.00"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTierModal({ open: false })}
              className="px-4 py-2 text-sm font-bold rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-bold rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] cursor-pointer"
            >
              Salvar faixa
            </button>
          </div>
        </form>
      </Modal>

      {/* Contract Create / Edit Modal */}
      <Modal
        open={contractModal.open}
        title={
          contractModal.editing
            ? `Editar contrato — ${getClientName(state.c, contractModal.editing.cli)}`
            : 'Novo contrato de plano'
        }
        onClose={() => setContractModal({ open: false })}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSaveContract} className="space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs text-[#4A5E7A] dark:text-[#9DB2CE] pb-1 border-b border-[#E3EAF4] dark:border-[#1B3050]">
            <span>Código único do contrato</span>
            <span
              data-testid="contract-modal-code-badge"
              className="font-mono-num font-extrabold text-[#8A6512] dark:text-[#E5BD59]"
            >
              {contractModal.editing?.codigo || nextContractCodePreview}
            </span>
          </div>

          {contractModal.editing && isContractLockedBySignature(contractModal.editing) && (
            <div className="rounded-lg border border-[#0E7A4F]/35 bg-[#ECFDF5] dark:bg-[#0B2A22] px-3 py-2 text-xs text-[#065F46] dark:text-[#A7F3D0]">
              Este contrato já foi assinado digitalmente. Para migrar de plano preservando o documento assinado, utilize <strong>Gerenciar no Cliente → Alterar plano</strong>.
            </div>
          )}

          {!contractModal.editing && (
            <label className="block text-xs font-bold">
              Cliente *
              <select
                required
                value={cCli}
                onChange={(e) => setCCli(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {state.c.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.codigo ? `${c.codigo} · ` : ''}
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold">
              Plano *
              <select
                required
                value={cPlanId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setCPlanId(nextId);
                  const pl = state.pl.find((x) => x.id === nextId);
                  const firstVal = pl?.precos[0]?.valor ? String(pl.precos[0].valor) : '';
                  setCTierVal(firstVal);
                  if (firstVal) setCValor(firstVal);
                  if (pl?.reajusteIndice) setCReajusteIndice(pl.reajusteIndice);
                }}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {state.pl.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                    {p.status === 'arquivado' ? ' (Arquivado)' : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-bold">
              Faixa cadastrada
              <select
                value={cTierVal}
                onChange={(e) => {
                  setCTierVal(e.target.value);
                  if (e.target.value) setCValor(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {(state.pl.find((p) => p.id === cPlanId)?.precos || []).map((t) => (
                  <option key={t.id} value={t.valor}>
                    {t.r} – {brl(t.valor)}
                  </option>
                ))}
                <option value="">Outro valor (definir agora)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold">
              Valor mensal (R$) *
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={cValor}
                onChange={(e) => setCValor(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-bold">
              Dia do vencimento *
              <input
                type="number"
                required
                min="1"
                max="31"
                value={cDia}
                onChange={(e) => setCDia(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-bold">
              Forma de pagamento
              <select
                value={cFormaPagamento}
                onChange={(e) => setCFormaPagamento(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold">
              Índice de reajuste
              <select
                value={cReajusteIndice}
                onChange={(e) => setCReajusteIndice(e.target.value as PlanAdjustmentIndex)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {ADJUSTMENT_INDICES.map((idx) => (
                  <option key={idx} value={idx}>
                    {PLAN_ADJUSTMENT_INDEX_LABELS[idx]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-bold">
              Situação do contrato
              <select
                value={cStatus}
                onChange={(e) => setCStatus(e.target.value as ContractStatus)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="ativo">Ativo</option>
                <option value="pendente">Pendente</option>
                <option value="vencido">Vencido</option>
                <option value="suspenso">Suspenso</option>
                <option value="cancelado">Cancelado</option>
              </select>
            </label>

            <label className="block text-xs font-bold">
              Expiração da vigência
              <input
                type="date"
                value={cFim}
                onChange={(e) => setCFim(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>

          {!contractModal.editing && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-bold">
                Primeiro mês *
                <input
                  type="month"
                  required
                  value={cIni}
                  onChange={(e) => setCIni(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-bold">
                Nº de parcelas *
                <input
                  type="number"
                  required
                  min="1"
                  max="60"
                  value={cParcels}
                  onChange={(e) => setCParcels(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>
          )}

          <label className="block text-xs font-bold">
            Observações contratuais
            <textarea
              rows={2}
              value={cObs}
              onChange={(e) => setCObs(e.target.value)}
              placeholder="Ex.: Desconto promocional nos 3 primeiros meses, inclusão de folha adicional..."
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          {contractModal.editing && (
            <label className="flex items-start gap-2 text-xs text-[#0A1D3B] dark:text-[#F1F5FB] cursor-pointer">
              <input
                type="checkbox"
                checked={cSyncFuture}
                onChange={(e) => setCSyncFuture(e.target.checked)}
                className="mt-0.5 rounded border-[#CBD5E1]"
              />
              <span>
                <strong>Sincronizar parcelas futuras em aberto</strong> (atualiza apenas parcelas
                ainda não vencidas e sem baixas registradas).
              </span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setContractModal({ open: false })}
              className="px-4 py-2 text-sm font-bold rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-bold rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] cursor-pointer"
            >
              {contractModal.editing ? 'Salvar alterações' : 'Criar contrato'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Contract Percentage Adjustment (Reajuste %) Modal */}
      <Modal
        open={Boolean(adjustTarget)}
        title={
          adjustTarget
            ? `Reajustar contrato — ${getClientName(state.c, adjustTarget.cli)}`
            : 'Reajustar contrato'
        }
        onClose={() => setAdjustTarget(null)}
        maxWidthClass="max-w-md"
      >
        {adjustTarget && (
          <form onSubmit={handleApplyAdjustment} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-bold">
                Índice aplicado
                <select
                  value={adjIndex}
                  onChange={(e) => setAdjIndex(e.target.value as PlanAdjustmentIndex)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                >
                  {ADJUSTMENT_INDICES.map((idx) => (
                    <option key={idx} value={idx}>
                      {PLAN_ADJUSTMENT_INDEX_LABELS[idx]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-bold">
                Percentual (%) *
                <input
                  type="number"
                  required
                  step="0.01"
                  data-testid="adjust-modal-percent"
                  value={adjPercent}
                  onChange={(e) => setAdjPercent(e.target.value)}
                  placeholder="Ex.: 4.85"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>

            {adjustPreviewValue && (
              <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1E3458] bg-[#F4F7FC] dark:bg-[#091529] p-3.5 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">Valor atual</span>
                  <span className="font-mono-num font-bold">
                    {brl(adjustPreviewValue.previous)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">Novo valor mensal</span>
                  <span className="font-mono-num text-sm font-extrabold text-[#0E7A4F] dark:text-[#4CC38A]">
                    {brl(adjustPreviewValue.next)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-[#DCE5F2] dark:border-[#1E3458]">
                  <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">Variação mensal</span>
                  <span className="font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    {adjustPreviewValue.diff >= 0 ? '+' : ''}
                    {brl(adjustPreviewValue.diff)}
                  </span>
                </div>
              </div>
            )}

            <label className="flex items-start gap-2 text-xs text-[#0A1D3B] dark:text-[#F1F5FB] cursor-pointer">
              <input
                type="checkbox"
                checked={adjSyncFuture}
                onChange={(e) => setAdjSyncFuture(e.target.checked)}
                className="mt-0.5 rounded border-[#CBD5E1]"
              />
              <span>
                Aplicar novo valor às{' '}
                <strong className="font-mono-num">
                  {adjustPreviewValue?.futureCount ?? 0} parcela(s) futura(s)
                </strong>{' '}
                em aberto (parcelas pagas, parciais ou vencidas não são alteradas).
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="px-4 py-2 text-sm font-bold rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="adjust-modal-submit"
                className="px-4 py-2 text-sm font-bold rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] cursor-pointer"
              >
                Aplicar reajuste
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Contract Expiration / Vigência Modal */}
      <Modal
        open={Boolean(vigenciaTarget)}
        title={
          vigenciaTarget
            ? `Vigência — ${getClientName(state.c, vigenciaTarget.cli)}`
            : 'Vigência do contrato'
        }
        onClose={() => setVigenciaTarget(null)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveVigencia} className="space-y-3">
          <label className="block text-xs font-bold">
            Data de expiração do contrato
            <input
              type="date"
              value={vigenciaFim}
              onChange={(e) => setVigenciaFim(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
            <span className="mt-1 block font-normal text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
              Contratos próximos dessa data entram automaticamente nas notificações do painel de
              planos e contratos.
            </span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setVigenciaTarget(null)}
              className="px-4 py-2 text-sm font-bold rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-bold rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] cursor-pointer"
            >
              Salvar vigência
            </button>
          </div>
        </form>
      </Modal>

      <ContractDetailsModal
        open={Boolean(detailContract)}
        contract={detailContract}
        state={state}
        clientCode={detailContract ? getClientCode(state.c, detailContract.cli) : ''}
        clientName={detailContract ? getClientName(state.c, detailContract.cli) : ''}
        plan={detailContractPlan}
        parcels={detailContractParcels}
        today={today}
        onClose={() => setDetailContractId(null)}
        onRenewContract={handleRenewContract}
        onAttachExistingDoc={handleAttachExistingDoc}
        onUploadContractDoc={handleUploadContractDoc}
        onUnlinkDoc={handleUnlinkDoc}
        onSelectParcels={onSelectContractParcels}
        onEditContract={openEditContractDialog}
        onPreviewFile={onPreviewFile}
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
