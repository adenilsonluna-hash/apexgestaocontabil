import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FilePenLine,
  FileText,
  History,
  Layers,
  Lock,
  PauseCircle,
  Percent,
  PlayCircle,
  Plus,
  Printer,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  AppState,
  Client,
  Contract,
  ContractStatus,
  PlanAdjustmentIndex,
} from '../types/apex';
import {
  changeClientContractPlan,
  computeContractEndDate,
  CONTRACT_STATUS_META,
  createAutomaticClientContract,
  generateAccountingServiceContractText,
  getPrimaryClientContract,
  isContractLockedBySignature,
  resolveContractEffectiveStatus,
  resolveContractPlanDisplay,
  transitionClientContractStatus,
} from '../utils/clientContractsEngine';
import { buildContractRenewalRecord } from '../utils/contractDetails';
import {
  generateContractInstallments,
  getContractExpirationInfo,
  getEntryRemainingAmount,
  PAYMENT_METHODS,
  roundCurrency,
} from '../utils/finance';
import { brl, formatDate, todayIso, uid } from '../utils/format';
import {
  applyContractAdjustment,
  isFutureUntouchedInstallment,
  PLAN_ADJUSTMENT_INDEX_LABELS,
  PLAN_BILLING_CYCLE_LABELS,
} from '../utils/plansAndContracts';
import {
  generateServiceContractDocBlob,
  generateServiceContractPdf,
  printServiceContractDocument,
  resolveContractPrintableText,
  resolveContractStructuredDocument,
} from '../utils/serviceContractPdf';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { triggerDownload } from '../utils/storage';
import { PreviewTarget } from './FilePreviewModal';
import { Modal } from './Modal';
import { PlansAndContractsWorkspace } from './PlansAndContractsWorkspace';
import { StatusLabel } from './StatusBadge';

export interface ClientPlansAndContractsPanelProps {
  client: Client;
  state: AppState;
  mode: 'admin' | 'portal';
  actorName?: string;
  canDelete?: boolean;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  onNavigateFinanceReceivables?: (contractId: string) => void;
  onOpenClientContracts?: (clientId: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
}

const ADJUSTMENT_INDICES: PlanAdjustmentIndex[] = [
  'IPCA',
  'IGPM',
  'INPC',
  'Salario Minimo',
  'Fixo',
];

const HISTORY_TYPE_LABELS: Record<string, string> = {
  contratacao: 'Contratação inicial',
  alteracao_plano: 'Mudança de plano',
  edicao_contrato: 'Edição do contrato',
  renovacao: 'Renovação de vigência',
  reajuste: 'Reajuste de honorários',
  status: 'Alteração de situação',
  encerramento: 'Encerramento do contrato',
  associacao_cliente: 'Associação ao cliente',
};

export function ClientPlansAndContractsPanel({
  client,
  state,
  mode,
  actorName = 'Equipe APEX',
  canDelete = false,
  onUpdateState,
  onNotify,
  onNavigateFinanceReceivables,
  onOpenClientContracts,
  onPreviewFile,
}: ClientPlansAndContractsPanelProps) {
  const today = todayIso();
  const isAdmin = mode === 'admin' && Boolean(onUpdateState);
  const [catalogOpen, setCatalogOpen] = useState(false);

  // Strictly isolated to this client's own contracts
  const clientContracts = useMemo(
    () => (state.m || []).filter((m) => m.cli === client.id),
    [state.m, client.id],
  );

  const primaryContract = useMemo(
    () => getPrimaryClientContract(state.m || [], client.id, state.l || [], today),
    [state.m, client.id, state.l, today],
  );

  const [selectedContractId, setSelectedContractId] = useState<string>('');
  const activeContract: Contract | null = useMemo(() => {
    if (selectedContractId) {
      const found = clientContracts.find((c) => c.id === selectedContractId);
      if (found) return found;
    }
    return primaryContract || clientContracts[0] || null;
  }, [selectedContractId, clientContracts, primaryContract]);

  const activeParcels = useMemo(
    () =>
      activeContract ? (state.l || []).filter((l) => l.mid === activeContract.id) : [],
    [activeContract, state.l],
  );

  const activePlanDisplay = useMemo(
    () => (activeContract ? resolveContractPlanDisplay(activeContract, state.pl || []) : null),
    [activeContract, state.pl],
  );

  const effectiveStatus: ContractStatus = useMemo(
    () =>
      activeContract
        ? resolveContractEffectiveStatus(activeContract, activeParcels, today)
        : 'pendente',
    [activeContract, activeParcels, today],
  );

  const expirationInfo = useMemo(
    () =>
      activeContract ? getContractExpirationInfo(activeContract, activeParcels, today) : null,
    [activeContract, activeParcels, today],
  );

  const parcelStats = useMemo(() => {
    const open = activeParcels.filter((p) => getEntryRemainingAmount(p) > 0);
    const overdue = open.filter((p) => p.venc < today);
    const paid = activeParcels.length - open.length;
    const nextOpen = [...open].sort((a, b) => a.venc.localeCompare(b.venc))[0];
    return { total: activeParcels.length, paid, openCount: open.length, overdueCount: overdue.length, nextOpen };
  }, [activeParcels, today]);

  // Unified chronological history (historicoPlanos + legacy renovacoes)
  const timelineItems = useMemo(() => {
    if (!activeContract) return [];
    const items: Array<{
      id: string;
      data: string;
      tipoLabel: string;
      titulo: string;
      detalhes?: string;
      beneficiosAnteriores?: string[];
      responsavel?: string;
    }> = [];

    for (const h of activeContract.historicoPlanos || []) {
      const tipoLabel = HISTORY_TYPE_LABELS[h.tipo] || 'Registro contratual';
      let titulo = h.observacao || tipoLabel;
      let detalhes: string | undefined;

      if (h.tipo === 'alteracao_plano' && h.planoAnteriorNome && h.planoNovoNome) {
        titulo = `${h.planoAnteriorNome} (${brl(h.planoAnteriorValor || 0)}) → ${h.planoNovoNome} (${brl(h.planoNovoValor || 0)})`;
        detalhes = h.observacao;
      } else if (h.tipo === 'contratacao' && h.planoNovoNome) {
        titulo = `Contratação: ${h.planoNovoNome} · ${brl(h.planoNovoValor || 0)}/mês`;
        detalhes = h.observacao;
      }

      items.push({
        id: h.id,
        data: h.data,
        tipoLabel,
        titulo,
        detalhes: detalhes !== titulo ? detalhes : undefined,
        beneficiosAnteriores: h.planoAnteriorBeneficios,
        responsavel: h.responsavel,
      });
    }

    for (const r of activeContract.renovacoes || []) {
      items.push({
        id: `ren-${r.id}`,
        data: r.data,
        tipoLabel:
          r.tipo === 'reajuste'
            ? 'Reajuste'
            : r.tipo === 'vigencia'
              ? 'Ajuste de vigência'
              : 'Renovação',
        titulo:
          r.mesesAdicionados > 0
            ? `Renovação de +${r.mesesAdicionados} mês(es) · ${brl(r.valorMensal)}/mês`
            : `Vigência atualizada para ${formatDate(r.novaVigencia)}`,
        detalhes: r.observacao,
        responsavel: r.responsavel,
      });
    }

    return items.sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  }, [activeContract]);

  const activeCatalogPlans = useMemo(() => {
    const active = (state.pl || []).filter((p) => p.status !== 'arquivado');
    return active.length > 0 ? active : state.pl || [];
  }, [state.pl]);

  // --- Modals state ---
  const [viewerOpen, setViewerOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');

  // Create / Change Plan modal
  const [planModalMode, setPlanModalMode] = useState<'create' | 'change' | null>(null);
  const [mPlanId, setMPlanId] = useState('');
  const [mTierVal, setMTierVal] = useState('');
  const [mValor, setMValor] = useState('');
  const [mDia, setMDia] = useState('10');
  const [mForma, setMForma] = useState<string>(PAYMENT_METHODS[0]);
  const [mIndice, setMIndice] = useState<PlanAdjustmentIndex>('IPCA');
  const [mInicio, setMInicio] = useState(today);
  const [mPrazo, setMPrazo] = useState('12');
  const [mFim, setMFim] = useState('');
  const [mObs, setMObs] = useState('');
  const [mSyncFuture, setMSyncFuture] = useState(true);
  const [mGenParcels, setMGenParcels] = useState(true);

  // Renew modal
  const [renewOpen, setRenewOpen] = useState(false);
  const [renewMonths, setRenewMonths] = useState('12');
  const [renewNote, setRenewNote] = useState('');

  // Adjustment modal
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjPercent, setAdjPercent] = useState('5');
  const [adjIndex, setAdjIndex] = useState<PlanAdjustmentIndex>('IPCA');
  const [adjSyncFuture, setAdjSyncFuture] = useState(true);

  // Status transition modal (suspender / encerrar / pendente / reativar)
  const [statusModal, setStatusModal] = useState<{
    open: boolean;
    nextStatus: ContractStatus;
    title: string;
  }>({ open: false, nextStatus: 'suspenso', title: '' });
  const [statusReason, setStatusReason] = useState('');

  const selectedModalPlan = useMemo(
    () => (state.pl || []).find((p) => p.id === mPlanId) || activeCatalogPlans[0],
    [state.pl, mPlanId, activeCatalogPlans],
  );

  // --- Actions ---
  const handleDownloadPdf = async () => {
    if (!activeContract || !activePlanDisplay) return;
    try {
      const { blob, filename } = await generateServiceContractPdf({
        contract: activeContract,
        client,
        planDisplay: activePlanDisplay,
        provider: state.config.prest,
        effectiveStatus,
      });
      await triggerDownload(filename, blob);
      onNotify(`Contrato ${activeContract.codigo || ''} baixado em PDF.`, true);
    } catch {
      onNotify('Não foi possível gerar o PDF do contrato.');
    }
  };

  const handlePreviewPdf = async () => {
    if (!activeContract || !activePlanDisplay || !onPreviewFile) return;
    try {
      const { blob, filename } = await generateServiceContractPdf({
        contract: activeContract,
        client,
        planDisplay: activePlanDisplay,
        provider: state.config.prest,
        effectiveStatus,
      });
      onPreviewFile(buildPdfPreviewTarget({ name: filename, blob }));
    } catch {
      onNotify('Não foi possível abrir a prévia PDF do contrato.');
    }
  };

  const handleDownloadDoc = async () => {
    if (!activeContract || !activePlanDisplay) return;
    try {
      const { blob, filename } = generateServiceContractDocBlob({
        contract: activeContract,
        client,
        planDisplay: activePlanDisplay,
        provider: state.config.prest,
      });
      await triggerDownload(filename, blob);
      onNotify(`Contrato ${activeContract.codigo || ''} baixado em DOC.`, true);
    } catch {
      onNotify('Não foi possível gerar o arquivo DOC do contrato.');
    }
  };

  const handleApplyStandardLegalModel = () => {
    if (!activeContract || !activePlanDisplay) return;
    const generated = generateAccountingServiceContractText({
      contractCode: activeContract.codigo || 'CTR-0001',
      client,
      planDisplay: {
        planNome: activePlanDisplay.planNome,
        planDesc: activePlanDisplay.planDesc,
        beneficios: activePlanDisplay.beneficios,
        periodicidade: activePlanDisplay.periodicidade,
        reajusteIndice: activePlanDisplay.reajusteIndice,
        faixaLabel: activePlanDisplay.faixaLabel,
      },
      provider: state.config.prest,
      valorMensal: activeContract.valor,
      diaVencimento: activeContract.dia,
      formaPagamento: activeContract.formaPagamento,
      dataContratacao: activeContract.dataContratacao || activeContract.criadoEm || today,
      inicioVigencia: activeContract.inicioVigencia || activeContract.criadoEm || today,
      prazoMeses: activeContract.prazoMeses,
      fimVigencia: activeContract.fim,
      observacoes: activeContract.observacoes,
    });
    setEditTitle(generated.titulo);
    setEditBody(generated.texto);
    onNotify(
      'Modelo jurídico padrão aplicado no editor. Revise e clique em "Salvar alterações do contrato" para confirmar.',
      true,
    );
  };

  const handlePrintContract = () => {
    if (!activeContract || !activePlanDisplay) return;
    const ok = printServiceContractDocument({
      contract: activeContract,
      client,
      planDisplay: activePlanDisplay,
      provider: state.config.prest,
      effectiveStatus,
    });
    if (!ok) {
      onNotify('Não foi possível abrir a impressão do contrato.');
    }
  };

  const openContractEditor = () => {
    if (!activeContract || !activePlanDisplay) return;
    if (isContractLockedBySignature(activeContract)) {
      onNotify(
        'Este contrato já foi assinado digitalmente e não pode ser alterado retroativamente. Utilize "Alterar plano" para gerar uma nova versão/aditivo.',
      );
      return;
    }
    const resolved = resolveContractPrintableText(
      activeContract,
      client,
      activePlanDisplay,
      state.config.prest,
    );
    setEditTitle(resolved.titulo);
    setEditBody(resolved.texto);
    setEditorOpen(true);
  };

  const handleSaveContractText = (e: FormEvent) => {
    e.preventDefault();
    if (!activeContract || !onUpdateState) return;
    const cleanTitle = editTitle.trim();
    const cleanBody = editBody.trim();
    if (!cleanBody) {
      onNotify('O texto do contrato não pode ficar vazio.');
      return;
    }
    const historyEntry = {
      id: uid(),
      data: today,
      tipo: 'edicao_contrato' as const,
      responsavel: actorName,
      observacao: 'Cláusulas e redação do contrato atualizadas manualmente.',
    };
    onUpdateState(
      (prev) => ({
        ...prev,
        m: prev.m.map((item) =>
          item.id === activeContract.id
            ? {
                ...item,
                tituloContrato: cleanTitle || item.tituloContrato,
                textoContrato: cleanBody,
                contratoAtualizadoEm: today,
                historicoPlanos: [...(item.historicoPlanos || []), historyEntry],
              }
            : item,
        ),
      }),
      `Editou texto do contrato ${activeContract.codigo || activeContract.id} de ${client.nome}`,
    );
    setEditorOpen(false);
    onNotify('Contrato salvo e atualizado com sucesso.', true);
  };

  const openPlanModal = (targetMode: 'create' | 'change') => {
    if (!activeCatalogPlans.length) {
      onNotify('Cadastre pelo menos um plano no Catálogo de Planos antes de contratar.');
      return;
    }
    const basePlan =
      targetMode === 'change' && activeContract
        ? activeCatalogPlans.find((p) => p.id !== activeContract.pl) ||
          state.pl.find((p) => p.id === activeContract.pl) ||
          activeCatalogPlans[0]
        : activeCatalogPlans[0];
    const firstTier = basePlan.precos[0];
    const defaultVal = firstTier ? String(firstTier.valor) : String(activeContract?.valor || 650);

    setMPlanId(basePlan.id);
    setMTierVal(firstTier ? String(firstTier.valor) : '');
    setMValor(defaultVal);
    setMDia(String(activeContract?.dia || 10));
    setMForma(activeContract?.formaPagamento || PAYMENT_METHODS[0]);
    setMIndice(basePlan.reajusteIndice || activeContract?.reajusteIndice || 'IPCA');
    setMInicio(today);
    setMPrazo(String(activeContract?.prazoMeses || 12));
    setMFim(computeContractEndDate(today, activeContract?.prazoMeses || 12) || '');
    setMObs('');
    setMSyncFuture(true);
    setMGenParcels(true);
    setPlanModalMode(targetMode);
  };

  const handlePlanSelectionChange = (nextPlanId: string) => {
    setMPlanId(nextPlanId);
    const plan = state.pl.find((p) => p.id === nextPlanId);
    if (!plan) return;
    if (plan.reajusteIndice) setMIndice(plan.reajusteIndice);
    if (plan.precos[0]) {
      setMTierVal(String(plan.precos[0].valor));
      setMValor(String(plan.precos[0].valor));
    } else {
      setMTierVal('');
    }
  };

  const handleSavePlanModal = (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState || !planModalMode) return;
    const plan = state.pl.find((p) => p.id === mPlanId);
    const val = roundCurrency(Number(mValor));
    const dia = Math.max(1, Math.min(31, Math.round(Number(mDia) || 10)));
    const prazoNum = Number(mPrazo) > 0 ? Math.round(Number(mPrazo)) : undefined;
    if (!plan || !Number.isFinite(val) || val <= 0) {
      onNotify('Selecione um plano e informe um valor mensal válido.');
      return;
    }
    const matchedTier = plan.precos.find((t) => Math.abs(t.valor - val) < 0.01)?.r;

    if (planModalMode === 'create' || !activeContract) {
      const created = createAutomaticClientContract({
        client,
        plan,
        existingContracts: state.m,
        provider: state.config.prest,
        valorMensal: val,
        faixaLabel: matchedTier,
        diaVencimento: dia,
        formaPagamento: mForma,
        reajusteIndice: mIndice,
        dataContratacao: today,
        inicioVigencia: mInicio || today,
        prazoMeses: prazoNum,
        fimVigencia: mFim.trim() || undefined,
        gerarParcelas: mGenParcels,
        status: 'ativo',
        observacoes: mObs.trim() || undefined,
        responsavel: actorName,
      });

      onUpdateState(
        (prev) => ({
          ...prev,
          m: [...prev.m, created.contract],
          l: [...prev.l, ...created.installments],
        }),
        `Contratou plano "${plan.nome}" para ${client.nome} e gerou contrato ${created.contract.codigo}`,
      );
      setSelectedContractId(created.contract.id);
      setPlanModalMode(null);
      onNotify(
        `Plano "${plan.nome}" contratado e contrato ${created.contract.codigo} gerado automaticamente.`,
        true,
      );
      return;
    }

    // Change existing contract's plan while preserving prior history & signed immutability
    const changed = changeClientContractPlan({
      contract: activeContract,
      client,
      newPlan: plan,
      allPlans: state.pl,
      allContracts: state.m,
      allEntries: state.l,
      provider: state.config.prest,
      newValor: val,
      faixaLabel: matchedTier,
      newDia: dia,
      newFormaPagamento: mForma,
      newReajusteIndice: mIndice,
      newPrazoMeses: prazoNum,
      newFim: mFim.trim() || undefined,
      today,
      responsavel: actorName,
      observacao: mObs.trim() || undefined,
      syncFutureInstallments: mSyncFuture,
      regenerateContractText: true,
    });

    onUpdateState(
      (prev) => ({
        ...prev,
        m: changed.updatedContracts,
        l: changed.updatedEntries,
      }),
      `Alterou plano de ${client.nome} para "${plan.nome}" (${brl(val)}/mês)`,
    );
    setSelectedContractId(changed.activeContract.id);
    setPlanModalMode(null);
    onNotify(
      changed.createdNewVersionBecauseSigned
        ? `Contrato assinado preservado! Nova versão ${changed.activeContract.codigo} gerada para o plano "${plan.nome}".`
        : `Plano alterado para "${plan.nome}" com histórico anterior preservado.`,
      true,
    );
  };

  const handleRenewSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeContract || !onUpdateState) return;
    const months = Math.max(1, Math.min(60, Math.round(Number(renewMonths) || 12)));
    const existing = activeParcels.sort((a, b) => b.venc.localeCompare(a.venc));
    const lastVenc = existing[0]?.venc || activeContract.fim || today;
    const [y, mo] = lastVenc.split('-').map(Number);
    const added = generateContractInstallments(activeContract, y, mo, months);
    const nextEndDate = added[added.length - 1]?.venc || computeContractEndDate(lastVenc, months);
    const renewalRecord = buildContractRenewalRecord({
      id: uid(),
      data: today,
      vigenciaAnterior: activeContract.fim || lastVenc,
      novaVigencia: nextEndDate || activeContract.fim || today,
      mesesAdicionados: months,
      valorMensal: activeContract.valor,
      responsavel: actorName,
      observacao: renewNote.trim() || `Renovação contratual de +${months} mês(es).`,
    });

    onUpdateState(
      (prev) => ({
        ...prev,
        m: prev.m.map((item) =>
          item.id === activeContract.id
            ? {
                ...item,
                status: 'ativo',
                fim:
                  nextEndDate && (!item.fim || item.fim < nextEndDate)
                    ? nextEndDate
                    : item.fim,
                renovacoes: [...(item.renovacoes || []), renewalRecord],
              }
            : item,
        ),
        l: [...prev.l, ...added],
      }),
      `Renovou contrato ${activeContract.codigo || ''} de ${client.nome} (+${months} meses)`,
    );
    setRenewOpen(false);
    setRenewNote('');
    onNotify(`Contrato renovado por +${months} mês(es) com novas parcelas geradas.`, true);
  };

  const handleAdjustSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeContract || !onUpdateState) return;
    const pct = Number(adjPercent);
    if (!Number.isFinite(pct) || pct === 0) {
      onNotify('Informe um percentual de reajuste diferente de zero.');
      return;
    }
    try {
      const result = applyContractAdjustment(
        activeContract,
        state.l,
        pct,
        today,
        adjSyncFuture,
        adjIndex,
      );
      const historyEntry = {
        id: uid(),
        data: today,
        tipo: 'reajuste' as const,
        planoAnteriorValor: result.previousValue,
        planoNovoValor: result.newValue,
        responsavel: actorName,
        observacao: `Reajuste de ${pct > 0 ? '+' : ''}${pct}% (${PLAN_ADJUSTMENT_INDEX_LABELS[adjIndex]}): ${brl(result.previousValue)} → ${brl(result.newValue)}.`,
      };
      onUpdateState(
        (prev) => ({
          ...prev,
          m: prev.m.map((item) =>
            item.id === activeContract.id
              ? {
                  ...result.updatedContract,
                  historicoPlanos: [...(item.historicoPlanos || []), historyEntry],
                }
              : item,
          ),
          l: result.updatedEntries,
        }),
        `Reajustou honorários de ${client.nome} (${brl(result.previousValue)} → ${brl(result.newValue)})`,
      );
      setAdjustOpen(false);
      onNotify(
        `Honorários reajustados para ${brl(result.newValue)}${result.updatedInstallmentsCount > 0 ? ` (${result.updatedInstallmentsCount} parcela(s) futura(s) atualizada(s))` : ''}.`,
        true,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível aplicar o reajuste.');
    }
  };

  const handleStatusSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeContract || !onUpdateState) return;
    const updated = transitionClientContractStatus({
      contract: activeContract,
      nextStatus: statusModal.nextStatus,
      today,
      responsavel: actorName,
      motivo: statusReason,
    });
    onUpdateState(
      (prev) => ({
        ...prev,
        m: prev.m.map((item) => (item.id === activeContract.id ? updated : item)),
      }),
      `Alterou situação do contrato ${activeContract.codigo || ''} de ${client.nome} para ${CONTRACT_STATUS_META[statusModal.nextStatus].label}`,
    );
    setStatusModal({ open: false, nextStatus: 'suspenso', title: '' });
    setStatusReason('');
    onNotify(
      `Situação do contrato atualizada para ${CONTRACT_STATUS_META[statusModal.nextStatus].label}.`,
      true,
    );
  };

  const resolvedContractDoc = useMemo(() => {
    if (!activeContract || !activePlanDisplay) return null;
    return resolveContractPrintableText(
      activeContract,
      client,
      activePlanDisplay,
      state.config.prest,
    );
  }, [activeContract, activePlanDisplay, client, state.config.prest]);

  const resolvedStructuredDoc = useMemo(() => {
    if (!activeContract || !activePlanDisplay) return null;
    return resolveContractStructuredDocument(
      activeContract,
      client,
      activePlanDisplay,
      state.config.prest,
    );
  }, [activeContract, activePlanDisplay, client, state.config.prest]);

  const futureUntouchedCount = useMemo(
    () =>
      activeContract
        ? activeParcels.filter((p) => isFutureUntouchedInstallment(p, activeContract.id, today))
            .length
        : 0,
    [activeContract, activeParcels, today],
  );

  // Empty State (no contract yet for this client)
  const statusMeta = CONTRACT_STATUS_META[effectiveStatus];
  const isSignedLocked = activeContract ? isContractLockedBySignature(activeContract) : false;

  return (
    <div data-testid="client-plans-contracts-panel" className="space-y-4">
      {!activeContract || !activePlanDisplay ? (
        <section
          data-testid="client-plans-empty-state"
          className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-8 text-center space-y-3"
        >
          <div className="mx-auto h-11 w-11 rounded-xl bg-[#F0FDFA] dark:bg-[#0D9488]/15 text-[#0F766E] dark:text-[#5EEAD4] flex items-center justify-center">
            <FileCheck2 className="h-5 w-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="font-display text-base font-extrabold text-[#0B1F40] dark:text-[#F1F5FB]">
              {isAdmin
                ? 'Nenhum plano contratado para este cliente'
                : 'Nenhum plano e contrato vinculado no momento'}
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
              {isAdmin
                ? 'Selecione um plano de serviços para incorporar as condições comerciais e gerar o contrato automaticamente para este cliente.'
                : 'Assim que o escritório concluir a vinculação do seu plano de serviços e contrato, todas as condições comerciais ficarão disponíveis aqui.'}
            </p>
          </div>
          {isAdmin && (
            <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                data-testid="client-contract-create-first-btn"
                onClick={() => openPlanModal('create')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1F40] via-[#0F3558] to-[#0E7A4F] text-white px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                Contratar plano e gerar contrato
              </button>
              <button
                type="button"
                data-testid="client-manage-plan-catalog-btn"
                onClick={() => setCatalogOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#223859] bg-white dark:bg-[#132440] px-3.5 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F5FB] hover:border-[#0D9488] cursor-pointer whitespace-nowrap"
              >
                <Layers className="h-3.5 w-3.5" />
                Catálogo de planos
              </button>
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Contract Version Selector (when client has multiple contracts / historical signed versions) */}
          {(clientContracts.length > 1 || isAdmin) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {clientContracts.length > 1 && (
              <div
                role="tablist"
                aria-label="Contratos do cliente"
                className="inline-flex flex-wrap rounded-xl bg-[#F1F3F9] dark:bg-[#132440] p-1 border border-[#DCE5F2] dark:border-[#1E3458] gap-1"
              >
                {clientContracts.map((ct) => {
                  const ctStatus = resolveContractEffectiveStatus(
                    ct,
                    state.l.filter((l) => l.mid === ct.id),
                    today,
                  );
                  const ctPlan = resolveContractPlanDisplay(ct, state.pl);
                  const isCurrent = ct.id === activeContract.id;
                  return (
                    <button
                      key={ct.id}
                      type="button"
                      role="tab"
                      aria-selected={isCurrent}
                      onClick={() => setSelectedContractId(ct.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                        isCurrent
                          ? 'bg-white dark:bg-[#0D1B33] text-[#0B1F40] dark:text-[#F1F5FB] shadow-xs'
                          : 'text-[#4B5A73] dark:text-[#9DB2CE] hover:text-[#0B1F40] dark:hover:text-white'
                      }`}
                    >
                      <span className="font-mono-num">{ct.codigo || 'Contrato'}</span> ·{' '}
                      {ctPlan.planNome} ({CONTRACT_STATUS_META[ctStatus].label})
                    </button>
                  );
                })}
              </div>
            )}
            {mode === 'portal' && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] dark:text-[#5EEAD4]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Visualização exclusiva e protegida do seu plano e contrato
              </span>
            )}
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="client-contract-change-plan-btn"
                onClick={() => openPlanModal('change')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#223859] bg-white dark:bg-[#132440] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F5FB] hover:border-[#0D9488] cursor-pointer whitespace-nowrap"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                Alterar plano
              </button>
              <button
                type="button"
                data-testid="client-contract-renew-btn"
                onClick={() => {
                  setRenewMonths('12');
                  setRenewNote('');
                  setRenewOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#223859] bg-white dark:bg-[#132440] px-3 py-1.5 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:border-[#0E7A4F] cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Renovar
              </button>
              <button
                type="button"
                data-testid="client-contract-adjust-btn"
                onClick={() => {
                  setAdjPercent('5');
                  setAdjIndex(activePlanDisplay.reajusteIndice);
                  setAdjSyncFuture(true);
                  setAdjustOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#223859] bg-white dark:bg-[#132440] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F5FB] hover:border-[#D4A437] cursor-pointer whitespace-nowrap"
              >
                <Percent className="h-3.5 w-3.5" />
                Reajustar
              </button>
              <button
                type="button"
                data-testid="client-manage-plan-catalog-btn"
                onClick={() => setCatalogOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#223859] bg-white dark:bg-[#132440] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F5FB] hover:border-[#0D9488] cursor-pointer whitespace-nowrap"
              >
                <Layers className="h-3.5 w-3.5" />
                Catálogo de planos
              </button>
              <button
                type="button"
                data-testid="client-contract-new-btn"
                onClick={() => openPlanModal('create')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1F40] via-[#0F3558] to-[#0E7A4F] text-white px-3 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Novo contrato
              </button>
            </div>
          )}
        </div>
      )}

      {/* Primary Contract & Plan Summary Surface */}
      <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden">
        {/* Top Plan Header + Monthly Value */}
        <div className="p-5 border-b border-[#E3EAF4] dark:border-[#1B3050] flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
              <span className="font-mono-num font-extrabold text-[#0F766E] dark:text-[#5EEAD4]">
                {activeContract.codigo || 'CONTRATO'}
              </span>
              <span aria-hidden="true">·</span>
              <StatusLabel
                tone={statusMeta.tone}
                label={statusMeta.label}
                showCheck={effectiveStatus === 'ativo'}
              />
              {isSignedLocked && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                    <Lock className="h-3 w-3" />
                    Assinado digitalmente (condições protegidas)
                  </span>
                </>
              )}
            </div>
            <h3
              data-testid="client-active-plan-name"
              className="font-display text-xl font-extrabold tracking-tight text-[#0B1F40] dark:text-[#F1F5FB]"
            >
              {activePlanDisplay.planNome}
              {activePlanDisplay.faixaLabel ? ` — ${activePlanDisplay.faixaLabel}` : ''}
            </h3>
            {activePlanDisplay.planDesc && (
              <p className="text-sm text-[#4B5A73] dark:text-[#B3BFD3] max-w-2xl">
                {activePlanDisplay.planDesc}
              </p>
            )}
          </div>

          <div className="lg:text-right shrink-0 space-y-0.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9DB2CE]">
              Honorários ({PLAN_BILLING_CYCLE_LABELS[activePlanDisplay.periodicidade]})
            </div>
            <div
              data-testid="client-active-plan-value"
              className="font-display text-2xl font-extrabold font-mono-num tabular-nums text-[#0E7A4F] dark:text-[#34D399]"
            >
              {brl(activeContract.valor)}
            </div>
            <div className="text-xs text-[#4B5A73] dark:text-[#9DB2CE] font-mono-num">
              Venc. dia {String(activeContract.dia).padStart(2, '0')} ·{' '}
              {activeContract.formaPagamento || 'Boleto'} ·{' '}
              {PLAN_ADJUSTMENT_INDEX_LABELS[activePlanDisplay.reajusteIndice]}
            </div>
          </div>
        </div>

        {/* Commercial Conditions Grid (Clean 4-column unboxed strip) */}
        <dl className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[#E3EAF4] dark:divide-[#1B3050] bg-[#FAFBFD] dark:bg-[#091529]/70 text-xs">
          <div className="p-4">
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9DB2CE]">
              Contratação e Vigência
            </dt>
            <dd className="mt-1 font-bold font-mono-num text-[#0B1F40] dark:text-[#F1F5FB]">
              Início: {formatDate(activeContract.inicioVigencia || activeContract.criadoEm)}
            </dd>
            <dd className="mt-0.5 text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
              Contratado em {formatDate(activeContract.dataContratacao || activeContract.criadoEm)}
            </dd>
          </div>

          <div className="p-4">
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9DB2CE]">
              Prazo e Vencimento
            </dt>
            <dd className="mt-1 font-bold font-mono-num text-[#0B1F40] dark:text-[#F1F5FB]">
              {activeContract.fim ? formatDate(activeContract.fim) : 'Prazo indeterminado'}
            </dd>
            <dd className="mt-0.5 text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
              {activeContract.prazoMeses
                ? `${activeContract.prazoMeses} mês(es)`
                : 'Renovação contínua'}
              {expirationInfo?.daysRemaining !== null && expirationInfo?.daysRemaining !== undefined
                ? expirationInfo.daysRemaining < 0
                  ? ` · vencido há ${Math.abs(expirationInfo.daysRemaining)}d`
                  : ` · ${expirationInfo.daysRemaining}d restante(s)`
                : ''}
            </dd>
          </div>

          <div className="p-4">
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9DB2CE]">
              Parcelas e Cobranças
            </dt>
            <dd className="mt-1 font-bold font-mono-num text-[#0B1F40] dark:text-[#F1F5FB]">
              {parcelStats.paid}/{parcelStats.total} paga(s)
            </dd>
            <dd className="mt-0.5 text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
              {parcelStats.overdueCount > 0 ? (
                <span className="font-bold text-[#B03A2E] dark:text-[#F07B6E]">
                  {parcelStats.overdueCount} em atraso
                </span>
              ) : parcelStats.nextOpen ? (
                `Próx.: ${formatDate(parcelStats.nextOpen.venc)}`
              ) : (
                'Sem parcelas em aberto'
              )}
              {isAdmin && onNavigateFinanceReceivables && parcelStats.total > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigateFinanceReceivables(activeContract.id)}
                  className="ml-2 font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                >
                  Ver parcelas
                </button>
              )}
            </dd>
          </div>

          <div className="p-4">
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9DB2CE]">
              Documento do Contrato
            </dt>
            <dd className="mt-1 font-bold text-[#0B1F40] dark:text-[#F1F5FB]">
              {activeContract.assinaturaDigital?.status === 'assinado'
                ? 'Assinado digitalmente'
                : activeContract.textoContrato
                  ? 'Gerado e disponível'
                  : 'Pronto para emissão'}
            </dd>
            <dd className="mt-0.5 text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
              {activeContract.contratoAtualizadoEm
                ? `Atualizado em ${formatDate(activeContract.contratoAtualizadoEm)}`
                : 'Preenchido com dados da APEX e cliente'}
            </dd>
          </div>
        </dl>

        {/* Included Services + Contract Document Actions */}
        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-2.5">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9DB2CE]">
              Serviços incluídos no plano ({activePlanDisplay.beneficios.length})
            </h4>
            {activePlanDisplay.beneficios.length > 0 ? (
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-[#1E293B] dark:text-[#E2E8F0]">
                {activePlanDisplay.beneficios.map((service, idx) => (
                  <li key={`${idx}-${service}`} className="flex items-start gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#0E7A4F] dark:text-[#34D399] shrink-0 mt-0.5" />
                    <span>{service}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
                Serviços contábeis, fiscais e consultivos conforme escopo descrito no contrato.
              </p>
            )}
            {activeContract.observacoes && (
              <div className="pt-2 border-t border-[#E8EDF5] dark:border-[#1B3050] text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
                <strong className="text-[#0B1F40] dark:text-[#F1F5FB]">Condições comerciais / Obs.:</strong>{' '}
                {activeContract.observacoes}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 lg:border-l border-[#E3EAF4] dark:border-[#1B3050] lg:pl-6 space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9DB2CE]">
              Contrato gerado ({activeContract.codigo || 'Documento'})
            </h4>
            <p className="text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
              Contrato preenchido automaticamente com os dados cadastrais de{' '}
              <strong className="text-[#0B1F40] dark:text-[#F1F5FB]">{client.nome}</strong>, da{' '}
              <strong className="text-[#0B1F40] dark:text-[#F1F5FB]">
                {state.config.prest.nome || 'APEX'}
              </strong>{' '}
              e do plano contratado.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="client-contract-view-btn"
                onClick={() => setViewerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5" />
                Visualizar
              </button>
              {isAdmin && (
                <button
                  type="button"
                  data-testid="client-contract-edit-btn"
                  onClick={openContractEditor}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#223859] bg-white dark:bg-[#132440] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F5FB] hover:border-[#0D9488] cursor-pointer whitespace-nowrap"
                >
                  <FilePenLine className="h-3.5 w-3.5" />
                  Editar
                </button>
              )}
              <button
                type="button"
                data-testid="client-contract-print-btn"
                onClick={handlePrintContract}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#223859] bg-white dark:bg-[#132440] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F5FB] hover:border-[#0D9488] cursor-pointer whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                Imprimir
              </button>
              {onPreviewFile && (
                <button
                  type="button"
                  data-testid="client-contract-preview-pdf-btn"
                  onClick={() => void handlePreviewPdf()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 px-3 py-2 text-xs font-bold text-[#0369A1] dark:text-[#7DD3FC] hover:brightness-95 cursor-pointer whitespace-nowrap"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Visualizar PDF
                </button>
              )}
              <button
                type="button"
                data-testid="client-contract-download-pdf-btn"
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0E7A4F]/40 bg-[#F0FDFA] dark:bg-[#0D9488]/15 px-3 py-2 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:brightness-95 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar PDF
              </button>
              <button
                type="button"
                data-testid="client-contract-download-doc-btn"
                onClick={() => void handleDownloadDoc()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#223859] bg-white dark:bg-[#132440] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F5FB] hover:border-[#0D9488] cursor-pointer whitespace-nowrap"
              >
                <FileText className="h-3.5 w-3.5" />
                Baixar DOC
              </button>
            </div>

            {isAdmin && (
              <div className="pt-2.5 border-t border-[#E8EDF5] dark:border-[#1B3050] flex flex-wrap items-center gap-2">
                {effectiveStatus !== 'ativo' && (
                  <button
                    type="button"
                    data-testid="client-contract-reactivate-btn"
                    onClick={() => {
                      setStatusReason('');
                      setStatusModal({
                        open: true,
                        nextStatus: 'ativo',
                        title: 'Reativar contrato',
                      });
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#0E7A4F] dark:text-[#34D399] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <PlayCircle className="h-3.5 w-3.5" />
                    Reativar
                  </button>
                )}
                {effectiveStatus === 'ativo' && (
                  <button
                    type="button"
                    data-testid="client-contract-suspend-btn"
                    onClick={() => {
                      setStatusReason('');
                      setStatusModal({
                        open: true,
                        nextStatus: 'suspenso',
                        title: 'Suspender contrato temporariamente',
                      });
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#B45309] dark:text-[#FBBF24] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <PauseCircle className="h-3.5 w-3.5" />
                    Suspender
                  </button>
                )}
                {effectiveStatus !== 'pendente' && effectiveStatus !== 'cancelado' && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusReason('');
                      setStatusModal({
                        open: true,
                        nextStatus: 'pendente',
                        title: 'Marcar contrato como pendente',
                      });
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#4B5A73] dark:text-[#9DB2CE] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    Marcar pendente
                  </button>
                )}
                {effectiveStatus !== 'cancelado' && (
                  <button
                    type="button"
                    data-testid="client-contract-cancel-btn"
                    onClick={() => {
                      setStatusReason('');
                      setStatusModal({
                        open: true,
                        nextStatus: 'cancelado',
                        title: 'Encerrar / Cancelar contrato',
                      });
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Encerrar contrato
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Chronological Plan & Contract History */}
      <section
        data-testid="client-contract-history-section"
        className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#E3EAF4] dark:border-[#1B3050] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#0F766E] dark:text-[#5EEAD4]" />
            <h4 className="font-display text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F5FB]">
              Histórico de planos, alterações e vigência ({timelineItems.length})
            </h4>
          </div>
          <span className="text-[11px] text-[#4B5A73] dark:text-[#9DB2CE] hidden sm:inline">
            Preservação integral das condições contratadas anteriormente
          </span>
        </div>

        {timelineItems.length > 0 ? (
          <div className="divide-y divide-[#E8EDF5] dark:divide-[#1B3050]">
            {timelineItems.map((item) => (
              <div key={item.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
                    <span className="font-bold text-[#0F766E] dark:text-[#5EEAD4]">
                      {item.tipoLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{formatDate(item.data)}</span>
                    {item.responsavel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.responsavel}</span>
                      </>
                    )}
                  </div>
                  <div className="font-bold text-[#0B1F40] dark:text-[#F1F5FB]">
                    {item.titulo}
                  </div>
                  {item.detalhes && (
                    <div className="text-[#4B5A73] dark:text-[#9DB2CE]">{item.detalhes}</div>
                  )}
                  {item.beneficiosAnteriores && item.beneficiosAnteriores.length > 0 && (
                    <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
                      Serviços do plano anterior preservados: {item.beneficiosAnteriores.join(', ')}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="px-5 py-5 text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
            Contratação registrada em {formatDate(activeContract.dataContratacao || activeContract.criadoEm)}. Alterações futuras de plano, renovações e reajustes aparecerão automaticamente nesta linha do tempo.
          </div>
        )}
      </section>

      {/* Contract Viewer Modal (Standardized with Central de Soluções visual sheet) */}
      <Modal
        open={viewerOpen}
        title={`Pré-visualização · ${resolvedStructuredDoc?.numeroContrato || activeContract.codigo || 'Contrato'}`}
        onClose={() => setViewerOpen(false)}
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E3EAF4] dark:border-[#1B3050] text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
            <span>
              Cliente: <strong className="text-[#0B1F40] dark:text-[#F1F5FB]">{client.nome}</strong> ·
              Plano: <strong className="text-[#0B1F40] dark:text-[#F1F5FB]">{activePlanDisplay.planNome}</strong> ·
              Valor: <strong className="font-mono-num text-[#0E7A4F] dark:text-[#34D399]">{brl(activeContract.valor)}</strong>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && !isSignedLocked && (
                <button
                  type="button"
                  onClick={() => {
                    setViewerOpen(false);
                    openContractEditor();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#223859] px-2.5 py-1 font-bold text-[#0B1F40] dark:text-[#F1F5FB] cursor-pointer"
                >
                  <FilePenLine className="h-3.5 w-3.5" />
                  Editar
                </button>
              )}
              <button
                type="button"
                onClick={handlePrintContract}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#223859] px-2.5 py-1 font-bold text-[#0B1F40] dark:text-[#F1F5FB] cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Imprimir
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadDoc()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#223859] px-2.5 py-1 font-bold text-[#0B1F40] dark:text-[#F1F5FB] cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" />
                Baixar DOC
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2.5 py-1 font-bold cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar PDF
              </button>
            </div>
          </div>

          {resolvedStructuredDoc ? (
            <div
              data-testid="client-contract-viewer-text"
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#091529] p-5 sm:p-6 max-h-[65vh] overflow-y-auto space-y-4 text-xs leading-relaxed text-[#0B1F40] dark:text-[#E8EDF7]"
            >
              {/* Centered Legal Title Banner — identical to Central de Soluções */}
              <div className="rounded-lg bg-[#F4F6FA] dark:bg-[#0D192D] border border-[#E0E4EC] dark:border-[#22314D] border-b-2 border-b-[#D4A437] p-3.5 text-center">
                <div className="font-extrabold text-sm text-[#0B1F40] dark:text-[#F1F3F8]">
                  {resolvedStructuredDoc.legalTitle}
                </div>
                <div className="mt-1 font-bold text-[#8C6A12] dark:text-[#D4A437]">
                  {resolvedStructuredDoc.subtitle}
                </div>
              </div>

              {activeContract.assinaturaDigital?.status === 'assinado' && (
                <div className="rounded-lg border border-[#0E7A5C] bg-[#ECF9F4] dark:bg-[#0E7A5C]/15 px-3.5 py-2.5 text-[11px] text-[#0E7A5C] dark:text-[#4CC38A]">
                  <div className="font-extrabold">
                    ASSINATURA DIGITAL CONFIRMADA POR:{' '}
                    {(activeContract.assinaturaDigital.signatarioNome || client.nome).toUpperCase()}
                    {activeContract.assinaturaDigital.assinadoEmIso
                      ? ` EM ${formatDate(activeContract.assinaturaDigital.assinadoEmIso.slice(0, 10))}`
                      : ''}
                  </div>
                  <div className="mt-0.5 font-mono-num text-[10px] text-[#162230] dark:text-[#CBD5E1]">
                    Protocolo: {activeContract.assinaturaDigital.protocolo}
                    {activeContract.assinaturaDigital.assinadoEmIso
                      ? ` · Timestamp UTC: ${activeContract.assinaturaDigital.assinadoEmIso}`
                      : ''}
                    {activeContract.assinaturaDigital.hashSha256
                      ? ` · SHA-256: ${activeContract.assinaturaDigital.hashSha256.slice(0, 16).toUpperCase()}…`
                      : ''}
                  </div>
                </div>
              )}

              {resolvedStructuredDoc.preamble && (
                <p className="whitespace-pre-line text-justify">
                  {resolvedStructuredDoc.preamble}
                </p>
              )}

              <div className="space-y-3.5">
                {resolvedStructuredDoc.clauses.map((clause, idx) => (
                  <div key={idx} className="space-y-1">
                    <div className="font-extrabold text-[#0B1F40] dark:text-[#D4A437]">
                      {clause.numero} — {clause.titulo}
                    </div>
                    <p className="whitespace-pre-line text-justify">{clause.conteudo}</p>
                  </div>
                ))}
              </div>

              <p className="text-justify">{resolvedStructuredDoc.closing}</p>
              <p className="text-center font-bold pt-2">{resolvedStructuredDoc.cityAndDate}</p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-8 pt-8">
                {resolvedStructuredDoc.signatures.map((sig, i) => (
                  <div
                    key={i}
                    className="border-t border-[#0B1F40] dark:border-[#B3BFD3] pt-1.5 text-center"
                  >
                    <div className="font-extrabold text-[11px]">{sig.nome}</div>
                    <div className="text-[10px] text-[#4B5A73] dark:text-[#B3BFD3]">{sig.sub}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <pre
              data-testid="client-contract-viewer-text"
              className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#162230] dark:text-[#E2E8F0] bg-[#FAFBFD] dark:bg-[#091529] border border-[#E3EAF4] dark:border-[#1B3050] rounded-xl p-5 max-h-[60vh] overflow-y-auto"
            >
              {resolvedContractDoc?.texto}
            </pre>
          )}
        </div>
      </Modal>

      {/* Contract Editor Modal (Admin only) */}
      <Modal
        open={editorOpen}
        title={`Editar contrato — ${activeContract.codigo || client.nome}`}
        onClose={() => setEditorOpen(false)}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveContractText} className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F8FAFD] dark:bg-[#091529] px-3.5 py-2.5 text-xs">
            <span className="text-[#4B5A73] dark:text-[#9DB2CE]">
              Padronizado conforme Resolução CFC nº 1.590/2020, Código Civil, LGPD e COAF.
            </span>
            <button
              type="button"
              data-testid="client-contract-apply-standard-btn"
              onClick={handleApplyStandardLegalModel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0D9488]/40 bg-[#F0FDFA] dark:bg-[#0D9488]/15 px-2.5 py-1 font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:brightness-95 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Aplicar modelo jurídico padrão
            </button>
          </div>
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Título do contrato
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-semibold text-[#0B1F40] dark:text-[#F1F5FB]"
            />
          </label>
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Redação e cláusulas do contrato
            <textarea
              data-testid="client-contract-editor-textarea"
              rows={16}
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3.5 py-2.5 text-xs leading-relaxed font-sans text-[#0B1F40] dark:text-[#F1F5FB]"
            />
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="rounded-xl border border-[#DCE5F2] dark:border-[#223859] px-4 py-2 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="client-contract-editor-save-btn"
              className="rounded-xl bg-gradient-to-r from-[#0B1F40] via-[#0F3558] to-[#0E7A4F] text-white px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer"
            >
              Salvar alterações do contrato
            </button>
          </div>
        </form>
      </Modal>
        </>
      )}

      {/* Create Contract / Change Plan Modal (Admin only — works even when client has no contract yet) */}
      <Modal
        open={Boolean(planModalMode)}
        title={
          planModalMode === 'change'
            ? `Alterar plano — ${client.nome}`
            : `Contratar plano e gerar contrato — ${client.nome}`
        }
        onClose={() => setPlanModalMode(null)}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSavePlanModal} className="space-y-3.5">
          {planModalMode === 'change' && (
            <div className="rounded-xl border border-[#D4A437]/35 bg-[#FFFBEB] dark:bg-[#2A2210]/45 px-3.5 py-2.5 text-xs text-[#7A5608] dark:text-[#F5D67B]">
              {isSignedLocked
                ? 'O contrato atual está assinado digitalmente e será preservado integralmente. Ao confirmar, será emitida uma nova versão de contrato com o novo plano e todo o histórico anterior mantido.'
                : 'O plano anterior e suas condições comerciais serão registrados automaticamente no histórico do cliente.'}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Plano de serviços *
              <select
                data-testid="client-plan-modal-select"
                value={mPlanId}
                onChange={(e) => handlePlanSelectionChange(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F5FB]"
              >
                {activeCatalogPlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Faixa de honorários
              <select
                value={mTierVal}
                onChange={(e) => {
                  setMTierVal(e.target.value);
                  if (e.target.value) setMValor(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F5FB]"
              >
                <option value="">Valor personalizado</option>
                {(selectedModalPlan?.precos || []).map((t) => (
                  <option key={t.id} value={String(t.valor)}>
                    {t.r} — {brl(t.valor)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {selectedModalPlan && (
            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#FAFBFD] dark:bg-[#091529] p-3 text-xs space-y-1.5">
              <div className="font-bold text-[#0B1F40] dark:text-[#F1F5FB]">
                {selectedModalPlan.nome}
                {selectedModalPlan.desc ? ` — ${selectedModalPlan.desc}` : ''}
              </div>
              {selectedModalPlan.beneficios && selectedModalPlan.beneficios.length > 0 && (
                <div className="text-[#4B5A73] dark:text-[#9DB2CE]">
                  Inclui: {selectedModalPlan.beneficios.join(' · ')}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Valor mensal (R$) *
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                data-testid="client-plan-modal-value"
                value={mValor}
                onChange={(e) => setMValor(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-mono-num"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Dia venc. *
              <input
                type="number"
                min="1"
                max="31"
                required
                value={mDia}
                onChange={(e) => setMDia(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-mono-num"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Forma pagto.
              <select
                value={mForma}
                onChange={(e) => setMForma(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-normal"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Índice reajuste
              <select
                value={mIndice}
                onChange={(e) => setMIndice(e.target.value as PlanAdjustmentIndex)}
                className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-normal"
              >
                {ADJUSTMENT_INDICES.map((idx) => (
                  <option key={idx} value={idx}>
                    {PLAN_ADJUSTMENT_INDEX_LABELS[idx]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Início vigência
              <input
                type="date"
                value={mInicio}
                onChange={(e) => {
                  setMInicio(e.target.value);
                  const months = Number(mPrazo);
                  if (months > 0 && e.target.value) {
                    setMFim(computeContractEndDate(e.target.value, months) || '');
                  }
                }}
                className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-mono-num"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Prazo (meses, 0 = indet.)
              <input
                type="number"
                min="0"
                max="60"
                value={mPrazo}
                onChange={(e) => {
                  setMPrazo(e.target.value);
                  const months = Number(e.target.value);
                  setMFim(
                    months > 0 ? computeContractEndDate(mInicio || today, months) || '' : '',
                  );
                }}
                className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-mono-num"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Vencimento / Término
              <input
                type="date"
                value={mFim}
                onChange={(e) => setMFim(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-mono-num"
              />
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Motivo / Condições comerciais adicionais
            <textarea
              rows={2}
              value={mObs}
              onChange={(e) => setMObs(e.target.value)}
              placeholder="Ex.: Upgrade para incluir folha de pagamento / desconto promocional de implantação..."
              className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-xs font-normal"
            />
          </label>

          {planModalMode === 'create' ? (
            <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F5FB] cursor-pointer">
              <input
                type="checkbox"
                checked={mGenParcels}
                onChange={(e) => setMGenParcels(e.target.checked)}
                className="h-4 w-4 accent-[#0B1F40]"
              />
              Gerar automaticamente as parcelas de honorários no Contas a Receber
            </label>
          ) : (
            !isSignedLocked && (
              <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F5FB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={mSyncFuture}
                  onChange={(e) => setMSyncFuture(e.target.checked)}
                  className="h-4 w-4 accent-[#0B1F40]"
                />
                Atualizar {futureUntouchedCount} parcela(s) futura(s) em aberto com o novo plano e valor
              </label>
            )
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPlanModalMode(null)}
              className="rounded-xl border border-[#DCE5F2] dark:border-[#223859] px-4 py-2 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="client-plan-modal-submit-btn"
              className="rounded-xl bg-gradient-to-r from-[#0B1F40] via-[#0F3558] to-[#0E7A4F] text-white px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer"
            >
              {planModalMode === 'change'
                ? 'Confirmar alteração de plano'
                : 'Contratar e gerar contrato'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Renew Contract Modal */}
      {activeContract && (
        <>
          <Modal
            open={renewOpen}
            title={`Renovar contrato — ${activeContract?.codigo || client.nome}`}
            onClose={() => setRenewOpen(false)}
            maxWidthClass="max-w-md"
          >
            <form onSubmit={handleRenewSubmit} className="space-y-3.5">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Meses a adicionar na vigência
                <input
                  type="number"
                  min="1"
                  max="60"
                  required
                  value={renewMonths}
                  onChange={(e) => setRenewMonths(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-mono-num"
                />
              </label>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Observação da renovação
                <textarea
                  rows={2}
                  value={renewNote}
                  onChange={(e) => setRenewNote(e.target.value)}
                  placeholder="Ex.: Renovação anual acordada com o cliente"
                  className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-xs font-normal"
                />
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRenewOpen(false)}
                  className="rounded-xl border border-[#DCE5F2] dark:border-[#223859] px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="client-contract-renew-confirm-btn"
                  className="rounded-xl bg-[#0E7A4F] text-white px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer"
                >
                  Confirmar renovação
                </button>
              </div>
            </form>
          </Modal>

          {/* Adjust Value Modal */}
          <Modal
            open={adjustOpen}
            title={`Reajustar honorários — ${activeContract?.codigo || client.nome}`}
            onClose={() => setAdjustOpen(false)}
            maxWidthClass="max-w-md"
          >
            <form onSubmit={handleAdjustSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Percentual (%)
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={adjPercent}
                    onChange={(e) => setAdjPercent(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-mono-num"
                  />
                </label>
                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Índice
                  <select
                    value={adjIndex}
                    onChange={(e) => setAdjIndex(e.target.value as PlanAdjustmentIndex)}
                    className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-sm font-normal"
                  >
                    {ADJUSTMENT_INDICES.map((idx) => (
                      <option key={idx} value={idx}>
                        {PLAN_ADJUSTMENT_INDEX_LABELS[idx]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F5FB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={adjSyncFuture}
                  onChange={(e) => setAdjSyncFuture(e.target.checked)}
                  className="h-4 w-4 accent-[#0B1F40]"
                />
                Aplicar nas {futureUntouchedCount} parcela(s) futura(s) em aberto
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAdjustOpen(false)}
                  className="rounded-xl border border-[#DCE5F2] dark:border-[#223859] px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer"
                >
                  Aplicar reajuste
                </button>
              </div>
            </form>
          </Modal>

          {/* Status Transition Modal */}
          <Modal
            open={statusModal.open}
            title={statusModal.title}
            onClose={() => setStatusModal({ open: false, nextStatus: 'suspenso', title: '' })}
            maxWidthClass="max-w-md"
          >
            <form onSubmit={handleStatusSubmit} className="space-y-3.5">
              <p className="text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
                Todos os registros, valores, parcelas e o histórico deste contrato serão preservados integralmente.
              </p>
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Motivo / Observação (opcional)
                <textarea
                  rows={2}
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="Informe o motivo da alteração de situação..."
                  className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F4F7FC] dark:bg-[#091529] px-3 py-2 text-xs font-normal"
                />
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setStatusModal({ open: false, nextStatus: 'suspenso', title: '' })}
                  className="rounded-xl border border-[#DCE5F2] dark:border-[#223859] px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="client-contract-status-confirm-btn"
                  className={`rounded-xl px-4 py-2 text-xs font-bold text-white cursor-pointer ${
                    statusModal.nextStatus === 'cancelado'
                      ? 'bg-[#B03A2E] hover:brightness-110'
                      : 'bg-[#0B1F40] hover:brightness-110'
                  }`}
                >
                  Confirmar
                </button>
              </div>
            </form>
          </Modal>
        </>
      )}

      {/* Plan Catalog & Unlinked Contracts Management Modal (inside Client's Planos e Contratos) */}
      {isAdmin && onUpdateState && (
        <Modal
          open={catalogOpen}
          title="Catálogo de Planos de Serviços"
          onClose={() => setCatalogOpen(false)}
          maxWidthClass="max-w-5xl"
        >
          <PlansAndContractsWorkspace
            state={state}
            activeClientId={client.id}
            actorName={actorName}
            canDelete={canDelete}
            today={today}
            defaultCatalogExpanded
            onOpenClientContracts={(cid) => {
              setCatalogOpen(false);
              onOpenClientContracts?.(cid);
            }}
            onSelectContractParcels={(contractId) => {
              setCatalogOpen(false);
              onNavigateFinanceReceivables?.(contractId);
            }}
            onUpdateState={onUpdateState}
            onPreviewFile={onPreviewFile}
            onNotify={onNotify}
          />
        </Modal>
      )}
    </div>
  );
}
