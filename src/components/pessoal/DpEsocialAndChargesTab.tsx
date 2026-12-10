import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Code2,
  Download,
  ExternalLink,
  FileWarning,
  Gavel,
  Plus,
  RefreshCw,
  Scale,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  AppState,
  EsocialEventCode,
  EsocialEventStatus,
  HrChargeGuide,
  HrChargeStatus,
  HrEsocialEvent,
  HrLaborProcessRecord,
} from '../../types/apex';
import {
  buildEsocialEventPayload,
  DP_OFFICIAL_PORTALS,
  ESOCIAL_EVENT_CATALOG,
} from '../../utils/dpCalculations';
import {
  buildDpSmartCalendar,
  evaluateCompanySpecialObligations,
} from '../../utils/dpIntelligence';
import { brl, formatDate, monthLabel, todayIso, uid } from '../../utils/format';
import { triggerDownload } from '../../utils/storage';
import { Modal } from '../Modal';
import { FieldWithHint, SectionGuideBanner } from './DpFieldHelp';

interface VaultCertificateMeta {
  id: string;
  label: string;
  subjectName: string;
  validTo: string;
  expired?: boolean;
}

interface DpEsocialAndChargesTabProps {
  state: AppState;
  selectedClientId: string;
  competencia: string;
  actorName: string;
  actorRole: string;
  canEdit: boolean;
  mode?: 'encargos' | 'esocial' | 'all';
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onLogDpAudit: (params: {
    clientId: string;
    operacao: string;
    moduloInterno: string;
    alvo?: string;
    detalhes?: string;
  }) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const ESOCIAL_STATUS_META: Record<EsocialEventStatus, { label: string; tone: string }> = {
  pendente_validacao: { label: 'Pendente validação', tone: 'text-slate-600 dark:text-slate-400' },
  validado_pronto: { label: 'Validado (Pronto p/ envio)', tone: 'text-sky-700 dark:text-sky-400' },
  erro_validacao: { label: 'Inconsistência (Corrigir)', tone: 'text-rose-700 dark:text-rose-400' },
  aguardando_envio_oficial: {
    label: 'Aguardando envio oficial',
    tone: 'text-amber-700 dark:text-amber-400',
  },
  rejeitado_governo: { label: 'Rejeitado (Reenviar)', tone: 'text-rose-700 dark:text-rose-400' },
  transmitido_confirmado: {
    label: 'Confirmado c/ protocolo',
    tone: 'text-emerald-700 dark:text-emerald-400',
  },
  retificado: { label: 'Retificado', tone: 'text-teal-700 dark:text-teal-400' },
};

const CHARGE_STATUS_LABELS: Record<HrChargeStatus, { label: string; tone: string }> = {
  pendente: { label: 'Pendente', tone: 'text-amber-700 dark:text-amber-400' },
  calculada: { label: 'Calculada', tone: 'text-slate-600 dark:text-slate-300' },
  gerada: { label: 'Guia gerada', tone: 'text-sky-700 dark:text-sky-400' },
  declarada: { label: 'Declarada', tone: 'text-indigo-700 dark:text-indigo-400' },
  transmitida: { label: 'Transmitida', tone: 'text-teal-700 dark:text-teal-400' },
  paga: { label: 'Quitada', tone: 'text-emerald-700 dark:text-emerald-400' },
  vencida: { label: 'Vencida', tone: 'text-rose-700 dark:text-rose-400' },
};

const PROCESS_TYPE_LABELS: Record<HrLaborProcessRecord['tipo'], string> = {
  reclamatoria: 'Reclamatória Trabalhista',
  acordo_judicial: 'Acordo Judicial (Homologado)',
  pensao_judicial: 'Ofício de Pensão Judicial',
  fiscalizacao_mte: 'Auto / Fiscalização MTE',
};

const PROCESS_STATUS_LABELS: Record<HrLaborProcessRecord['status'], string> = {
  em_andamento: 'Em andamento',
  acordo_ativo: 'Acordo ativo',
  liquidado: 'Liquidado',
  arquivado: 'Arquivado',
};

const ESOCIAL_GROUPS: Array<
  'Tabelas' | 'Não Periódicos' | 'Periódicos' | 'SST' | 'Processos Trabalhistas'
> = ['Tabelas', 'Não Periódicos', 'Periódicos', 'SST', 'Processos Trabalhistas'];

export function DpEsocialAndChargesTab({
  state,
  selectedClientId,
  competencia,
  actorName,
  actorRole,
  canEdit,
  mode = 'all',
  onUpdateState,
  onLogDpAudit,
  onNotify,
}: DpEsocialAndChargesTabProps) {
  const today = todayIso();
  const [section, setSection] = useState<'esocial' | 'encargos'>(
    mode === 'encargos' ? 'encargos' : 'esocial',
  );
  const [vaultCerts, setVaultCerts] = useState<VaultCertificateMeta[]>([]);
  const [selectedCertId, setSelectedCertId] = useState('');
  const [procuracaoInfo, setProcuracaoInfo] = useState('Procuração Eletrônica e-CAC APEX');
  const [ambiente, setAmbiente] = useState<'producao' | 'producao_restrita'>('producao');
  const [eventCode, setEventCode] = useState<EsocialEventCode>('S-1200');
  const [eventEmpId, setEventEmpId] = useState('');
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [xmlModalEvent, setXmlModalEvent] = useState<HrEsocialEvent | null>(null);
  const [manualProtocolEvent, setManualProtocolEvent] = useState<HrEsocialEvent | null>(null);
  const [manualProtocolVal, setManualProtocolVal] = useState('');
  const [manualReciboVal, setManualReciboVal] = useState('');

  // Reclamatórias Trabalhistas (S-2500 / S-2501)
  const [procOpen, setProcOpen] = useState(false);
  const [procNumero, setProcNumero] = useState('');
  const [procReclamante, setProcReclamante] = useState('');
  const [procVara, setProcVara] = useState('');
  const [procTipo, setProcTipo] = useState<HrLaborProcessRecord['tipo']>('reclamatoria');
  const [procValor, setProcValor] = useState('');
  const [procData, setProcData] = useState(today);
  const [procEvento, setProcEvento] = useState<'S-2500' | 'S-2501'>('S-2500');
  const [procObs, setProcObs] = useState('');

  useEffect(() => {
    if (mode === 'encargos') setSection('encargos');
    else if (mode === 'esocial') setSection('esocial');
  }, [mode]);

  useEffect(() => {
    let active = true;
    fetch('/api/cert-vault/certificates', {
      headers: { 'X-Apex-Role': actorRole, 'X-Apex-Actor': actorName },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.certificates) return;
        const list = json.certificates as VaultCertificateMeta[];
        setVaultCerts(list);
        const firstValid = list.find((c) => !c.expired) || list[0];
        if (firstValid) setSelectedCertId(firstValid.id);
      })
      .catch(() => {
        // Vault optional in offline mode
      });
    return () => {
      active = false;
    };
  }, [actorRole, actorName]);

  const activeClient = useMemo(
    () => (selectedClientId ? state.c.find((c) => c.id === selectedClientId) : state.c[0]),
    [state.c, selectedClientId],
  );

  const companyEmployees = useMemo(
    () =>
      (state.hrEmployees || []).filter((e) =>
        activeClient ? e.cli === activeClient.id : true,
      ),
    [state.hrEmployees, activeClient],
  );

  const scopedEvents = useMemo(
    () =>
      (state.hrEsocialEvents || [])
        .filter((ev) => !selectedClientId || ev.cli === selectedClientId)
        .sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm)),
    [state.hrEsocialEvents, selectedClientId],
  );

  const scopedCharges = useMemo(
    () =>
      (state.hrCharges || [])
        .filter((c) => !selectedClientId || c.cli === selectedClientId)
        .sort((a, b) => a.vencimento.localeCompare(b.vencimento)),
    [state.hrCharges, selectedClientId],
  );

  const scopedProcesses = useMemo(
    () =>
      (state.hrLaborProcesses || [])
        .filter((p) => !selectedClientId || p.cli === selectedClientId)
        .sort((a, b) => b.dataDecisao.localeCompare(a.dataDecisao)),
    [state.hrLaborProcesses, selectedClientId],
  );

  const smartCalendar = useMemo(
    () => buildDpSmartCalendar(state, selectedClientId || undefined, competencia, today),
    [state, selectedClientId, competencia, today],
  );

  const specialObligations = useMemo(() => {
    if (!activeClient) return null;
    return evaluateCompanySpecialObligations(
      activeClient,
      state.hrEmployees || [],
      state.hrLaborProcesses || [],
    );
  }, [activeClient, state.hrEmployees, state.hrLaborProcesses]);

  const selectedCert = vaultCerts.find((c) => c.id === selectedCertId);

  const handleGenerateEvent = (overrideCode?: EsocialEventCode, extraEmpId?: string) => {
    if (!activeClient) {
      onNotify('Selecione uma empresa cliente para gerar eventos do eSocial.');
      return;
    }
    const targetCode = overrideCode || eventCode;
    const targetEmp =
      companyEmployees.find((e) => e.id === (extraEmpId || eventEmpId)) || companyEmployees[0];
    const matchingBatch = (state.hrPayrollBatches || []).find(
      (b) => b.cli === activeClient.id && b.competencia === competencia,
    );

    const created = buildEsocialEventPayload({
      code: targetCode,
      client: activeClient,
      employee: targetEmp,
      batch: matchingBatch,
      competencia,
      ambiente,
      certificadoId: selectedCert?.id,
      certificadoTitular: selectedCert?.subjectName,
      procuracaoInfo: selectedCert ? undefined : procuracaoInfo.trim() || undefined,
      createdBy: actorName,
      today,
    });

    onUpdateState(
      (prev) => ({
        ...prev,
        hrEsocialEvents: [created, ...(prev.hrEsocialEvents || [])],
      }),
      `Gerou evento eSocial ${targetCode} (${activeClient.nome} · ${monthLabel(competencia)})`,
    );

    onLogDpAudit({
      clientId: activeClient.id,
      operacao: `Geração e validação XML eSocial ${targetCode}`,
      moduloInterno: 'eSocial',
      alvo: targetEmp ? `${targetEmp.nome} (${competencia})` : `${activeClient.nome} (${competencia})`,
      detalhes:
        created.status === 'erro_validacao'
          ? `${created.rejeicoes.length} inconsistência(s)`
          : 'XML S-1.3 validado',
    });

    onNotify(
      created.status === 'erro_validacao'
        ? `Evento ${targetCode} gerado com inconsistências cadastrais. Revise antes de transmitir.`
        : `Evento ${targetCode} validado em XML S-1.3 e adicionado à fila de transmissão.`,
      created.status !== 'erro_validacao',
    );
  };

  const handleValidateAndTransmit = async (ev: HrEsocialEvent) => {
    setBusyEventId(ev.id);
    try {
      const res = await fetch('/api/pessoal/esocial/validate-and-transmit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
          'X-Apex-Role': actorRole,
          'X-Apex-Actor': actorName,
        },
        body: JSON.stringify({
          codigoEvento: ev.codigoEvento,
          empresaDocumento: ev.empresaDocumento,
          empresaNome: ev.empresaNome,
          competencia: ev.competencia,
          ambiente: ev.ambiente,
          xmlPayload: ev.xmlPayload,
          certificadoId: ev.certificadoId || selectedCert?.id || '',
          procuracaoInfo: ev.procuracaoInfo || procuracaoInfo,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        onNotify(json.error || 'Erro ao validar/transmitir evento eSocial.');
        return;
      }

      const nextStatus: EsocialEventStatus = json.officialConfirmed
        ? 'transmitido_confirmado'
        : (json.status as EsocialEventStatus) || 'aguardando_envio_oficial';

      onUpdateState(
        (prev) => ({
          ...prev,
          hrEsocialEvents: (prev.hrEsocialEvents || []).map((item) =>
            item.id === ev.id
              ? {
                  ...item,
                  status: nextStatus,
                  protocolo: json.officialConfirmed ? json.protocolo : item.protocolo,
                  recibo: json.officialConfirmed ? json.recibo : item.recibo,
                  validacoes: Array.isArray(json.validations) ? json.validations : item.validacoes,
                  rejeicoes: Array.isArray(json.rejeicoes) ? json.rejeicoes : [],
                  certificadoTitular: json.certificadoTitular || item.certificadoTitular,
                  mensagemRetorno: json.message,
                  tentativas: item.tentativas + 1,
                  atualizadoEm: today,
                }
              : item,
          ),
        }),
        `Validou/enviou evento eSocial ${ev.codigoEvento} (${ev.empresaNome})`,
      );

      onLogDpAudit({
        clientId: ev.cli,
        operacao: json.officialConfirmed
          ? `Transmissão oficial confirmada (${ev.codigoEvento})`
          : `Validação técnica eSocial (${ev.codigoEvento})`,
        moduloInterno: 'eSocial',
        alvo: `${ev.empresaNome} · ${ev.competencia}`,
        detalhes: json.message,
      });

      onNotify(
        json.message,
        Boolean(json.officialConfirmed || nextStatus === 'aguardando_envio_oficial'),
      );
    } catch {
      onNotify('Não foi possível contatar o servidor para validação do evento eSocial.');
    } finally {
      setBusyEventId(null);
    }
  };

  const handleSaveOfficialProtocol = () => {
    if (!manualProtocolEvent || !manualProtocolVal.trim()) {
      onNotify('Informe o protocolo oficial retornado pelo portal do eSocial.');
      return;
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        hrEsocialEvents: (prev.hrEsocialEvents || []).map((item) =>
          item.id === manualProtocolEvent.id
            ? {
                ...item,
                status: 'transmitido_confirmado',
                protocolo: manualProtocolVal.trim(),
                recibo: manualReciboVal.trim() || undefined,
                rejeicoes: [],
                mensagemRetorno: `Protocolo oficial registrado manualmente após confirmação no portal eSocial por ${actorName}.`,
                atualizadoEm: today,
              }
            : item,
        ),
      }),
      `Registrou protocolo oficial eSocial ${manualProtocolVal.trim()}`,
    );

    onLogDpAudit({
      clientId: manualProtocolEvent.cli,
      operacao: `Registro de protocolo oficial eSocial (${manualProtocolEvent.codigoEvento})`,
      moduloInterno: 'eSocial',
      alvo: manualProtocolVal.trim(),
    });

    setManualProtocolEvent(null);
    setManualProtocolVal('');
    setManualReciboVal('');
    onNotify('Protocolo oficial vinculado ao evento eSocial.', true);
  };

  const handleDownloadXml = async (ev: HrEsocialEvent) => {
    const blob = new Blob([ev.xmlPayload], { type: 'application/xml;charset=utf-8' });
    await triggerDownload(`${ev.codigoEvento}-${ev.competencia}-${ev.id.slice(0, 6)}.xml`, blob);
    onNotify(`Arquivo XML ${ev.codigoEvento} baixado.`, true);
  };

  const handleUpdateChargeStatus = (guide: HrChargeGuide, nextStatus: HrChargeStatus) => {
    onUpdateState(
      (prev) => ({
        ...prev,
        hrCharges: (prev.hrCharges || []).map((g) =>
          g.id === guide.id
            ? { ...g, status: nextStatus, atualizadoEm: today, atualizadoPor: actorName }
            : g,
        ),
      }),
      `Atualizou guia ${guide.titulo} para ${CHARGE_STATUS_LABELS[nextStatus].label}`,
    );
    onNotify(
      `Status de "${guide.titulo}" atualizado para ${CHARGE_STATUS_LABELS[nextStatus].label}.`,
      true,
    );
  };

  const handleCreateLaborProcess = (e: FormEvent) => {
    e.preventDefault();
    if (!activeClient) {
      onNotify('Selecione uma empresa cliente para registrar o processo trabalhista.');
      return;
    }
    if (!procNumero.trim() || !procReclamante.trim()) {
      onNotify('Informe o número do processo e o nome do reclamante/parte.');
      return;
    }
    const valorNum = Number(procValor.replace(',', '.')) || 0;
    const item: HrLaborProcessRecord = {
      id: uid(),
      cli: activeClient.id,
      reclamanteNome: procReclamante.trim(),
      numeroProcesso: procNumero.trim(),
      varaTrabalho: procVara.trim() || undefined,
      tipo: procTipo,
      valorCondenacaoOuAcordo: valorNum,
      dataDecisao: procData || today,
      eventoEsocial: procEvento,
      status: 'em_andamento',
      observacoes: procObs.trim() || undefined,
      criadoEm: today,
      criadoPor: actorName,
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        hrLaborProcesses: [item, ...(prev.hrLaborProcesses || [])],
      }),
      `Registrou processo trabalhista ${item.numeroProcesso} (${activeClient.nome})`,
    );
    onLogDpAudit({
      clientId: activeClient.id,
      operacao: 'Registro de Processo / Reclamatória Trabalhista',
      moduloInterno: 'Encargos e Obrigações',
      alvo: `${item.numeroProcesso} · ${item.reclamanteNome}`,
      detalhes: `${PROCESS_TYPE_LABELS[item.tipo]} · ${brl(item.valorCondenacaoOuAcordo)}`,
    });

    setProcNumero('');
    setProcReclamante('');
    setProcVara('');
    setProcValor('');
    setProcObs('');
    setProcOpen(false);
    onNotify('Processo trabalhista registrado. Você pode gerar S-2500 ou S-2501 com um clique.', true);
  };

  const handleUpdateProcessStatus = (
    proc: HrLaborProcessRecord,
    nextStatus: HrLaborProcessRecord['status'],
  ) => {
    onUpdateState((prev) => ({
      ...prev,
      hrLaborProcesses: (prev.hrLaborProcesses || []).map((p) =>
        p.id === proc.id ? { ...p, status: nextStatus } : p,
      ),
    }));
    onNotify(`Processo ${proc.numeroProcesso} marcado como ${PROCESS_STATUS_LABELS[nextStatus]}.`, true);
  };

  const handleDeleteProcess = (proc: HrLaborProcessRecord) => {
    onUpdateState((prev) => ({
      ...prev,
      hrLaborProcesses: (prev.hrLaborProcesses || []).filter((p) => p.id !== proc.id),
    }));
    onNotify(`Processo ${proc.numeroProcesso} removido.`, true);
  };

  return (
    <div className="space-y-5" data-testid={section === 'encargos' ? 'dp-encargos-panel' : 'dp-esocial-panel'}>
      {section === 'esocial' ? (
        <SectionGuideBanner
          title="Central eSocial (Leiaute S-1.3 — 24 Eventos)"
          description="Gere e valide arquivos XML do eSocial para Tabelas (S-1000 a S-1020), Admissões, Folha (S-1200/S-1210/S-1298/S-1299), SST (S-2210/S-2220/S-2240) e Reclamatórias (S-2500/S-2501)."
          tip="Nenhum evento é marcado como transmitido sem confirmação ou protocolo oficial do governo. Baixe o XML ou registre o protocolo recebido no Portal eSocial."
        />
      ) : (
        <SectionGuideBanner
          title="Encargos, Obrigações Acessórias, Cotas e Calendário Trabalhista"
          description="Acompanhe guias de FGTS Digital, DCTFWeb (INSS/IRRF), prazos legais do mês, cotas de Jovem Aprendiz e PCD, além de Reclamatórias Trabalhistas."
          tip="As guias são geradas automaticamente ao fechar a folha mensal. Use os botões de status para controlar envio ao cliente e quitação."
        />
      )}

      {/* Sub-tabs (only in 'all' mode) + Official Gov Portal Links */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {mode === 'all' ? (
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setSection('esocial')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition whitespace-nowrap cursor-pointer ${
                section === 'esocial'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              <span>Eventos eSocial (S-1.3) ({scopedEvents.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('encargos')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition whitespace-nowrap cursor-pointer ${
                section === 'encargos'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <FileWarning className="h-3.5 w-3.5" />
              <span>FGTS Digital, DCTFWeb e Encargos ({scopedCharges.length})</span>
            </button>
          </div>
        ) : (
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {section === 'esocial'
              ? `${scopedEvents.length} evento(s) na fila da empresa/carteira · Competência ${monthLabel(competencia)}`
              : `${scopedCharges.length} guia(s) · ${smartCalendar.length} prazo(s) no calendário · ${scopedProcesses.length} processo(s)`}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-teal-700 dark:text-teal-300">
          <a
            href={DP_OFFICIAL_PORTALS.esocialWeb}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:underline whitespace-nowrap"
          >
            Portal eSocial <ExternalLink className="h-3 w-3" />
          </a>
          <a
            href={DP_OFFICIAL_PORTALS.fgtsDigital}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:underline whitespace-nowrap"
          >
            FGTS Digital <ExternalLink className="h-3 w-3" />
          </a>
          <a
            href={DP_OFFICIAL_PORTALS.dctfWebEcac}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:underline whitespace-nowrap"
          >
            DCTFWeb / e-CAC <ExternalLink className="h-3 w-3" />
          </a>
          <a
            href={DP_OFFICIAL_PORTALS.empregadorWeb}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:underline whitespace-nowrap"
          >
            Empregador Web <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {section === 'esocial' && (
        <div className="space-y-4">
          {/* Event Generator & Certificate Binding */}
          {canEdit && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-teal-600" />
                  <span>Gerar e Validar Evento eSocial (Leiaute S-1.3)</span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Valida estrutura XML e regras cadastrais antes da transmissão oficial.
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <FieldWithHint
                    label="Evento eSocial (24 eventos S-1.3)"
                    hint="Agrupados por Tabelas, Admissão/Rescisão, Folha, SST e Processos."
                  >
                    <select
                      value={eventCode}
                      onChange={(e) => setEventCode(e.target.value as EsocialEventCode)}
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      {ESOCIAL_GROUPS.map((group) => (
                        <optgroup key={group} label={group}>
                          {Object.entries(ESOCIAL_EVENT_CATALOG)
                            .filter(([, meta]) => meta.grupo === group)
                            .map(([code, meta]) => (
                              <option key={code} value={code}>
                                {code} — {meta.titulo}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-3">
                  <FieldWithHint
                    label="Funcionário (eventos individuais)"
                    hint="Necessário para S-2200, S-1200, S-2230, S-2299 e SST."
                  >
                    <select
                      value={eventEmpId || companyEmployees[0]?.id || ''}
                      onChange={(e) => setEventEmpId(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      {companyEmployees.length === 0 ? (
                        <option value="">Sem funcionários cadastrados</option>
                      ) : (
                        companyEmployees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.nome}
                          </option>
                        ))
                      )}
                    </select>
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-2">
                  <FieldWithHint
                    label="Certificado / Procuração"
                    hint="Usa o Cofre Digital APEX ou Procuração e-CAC."
                  >
                    {vaultCerts.length > 0 ? (
                      <select
                        value={selectedCertId}
                        onChange={(e) => setSelectedCertId(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      >
                        {vaultCerts.map((cert) => (
                          <option key={cert.id} value={cert.id}>
                            {cert.label || cert.subjectName} {cert.expired ? '(Vencido)' : '(Válido)'}
                          </option>
                        ))}
                        <option value="">Usar Procuração Eletrônica</option>
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={procuracaoInfo}
                        onChange={(e) => setProcuracaoInfo(e.target.value)}
                        placeholder="Procuração e-CAC / A1"
                        className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    )}
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-1">
                  <FieldWithHint label="Ambiente" hint="Prod. = oficial">
                    <select
                      value={ambiente}
                      onChange={(e) => setAmbiente(e.target.value as 'producao' | 'producao_restrita')}
                      className="w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      <option value="producao">Prod.</option>
                      <option value="producao_restrita">Homol.</option>
                    </select>
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-2 flex items-end pb-0.5">
                  <button
                    type="button"
                    data-testid="dp-generate-esocial-btn"
                    onClick={() => handleGenerateEvent()}
                    disabled={!activeClient}
                    className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" /> Gerar XML
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Events Queue Table */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white">
              Fila e Histórico de Eventos eSocial ({scopedEvents.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs" data-testid="dp-esocial-table">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Evento / Competência</th>
                    <th className="py-2.5 px-3">Empresa / Trabalhador</th>
                    <th className="py-2.5 px-3">Certificado / Procuração</th>
                    <th className="py-2.5 px-3">Situação / Protocolo</th>
                    <th className="py-2.5 px-4 text-right">Operações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {scopedEvents.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                        Nenhum evento eSocial gerado ainda. Gere um evento acima ou conclua uma admissão, folha, afastamento ou rescisão.
                      </td>
                    </tr>
                  ) : (
                    scopedEvents.map((ev) => {
                      const st = ESOCIAL_STATUS_META[ev.status];
                      return (
                        <tr
                          key={ev.id}
                          data-testid={`dp-esocial-row-${ev.id}`}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                        >
                          <td className="py-2.5 px-4">
                            <div className="font-mono font-bold text-slate-900 dark:text-white">
                              {ev.codigoEvento}{' '}
                              <span className="font-sans font-normal text-slate-600 dark:text-slate-300">
                                · {ev.descricaoEvento}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              Comp. {ev.competencia} ·{' '}
                              {ev.ambiente === 'producao' ? 'Produção' : 'Produção Restrita'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {ev.empresaNome}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {ev.funcionarioNome
                                ? `${ev.funcionarioNome} (${ev.funcionarioCpf || ''})`
                                : ev.empresaDocumento}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-300">
                            {ev.certificadoTitular || ev.procuracaoInfo || 'Não vinculado'}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className={`font-semibold ${st.tone}`}>{st.label}</div>
                            {ev.protocolo ? (
                              <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                                Prot.: {ev.protocolo}
                              </div>
                            ) : (
                              <div
                                className="text-[11px] text-slate-500 max-w-xs truncate"
                                title={ev.mensagemRetorno}
                              >
                                {ev.rejeicoes[0] || ev.mensagemRetorno || 'Sem protocolo oficial'}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setXmlModalEvent(ev)}
                                title="Inspecionar XML e validações"
                                aria-label={`Ver XML ${ev.codigoEvento}`}
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Code2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadXml(ev)}
                                title="Baixar XML S-1.3"
                                aria-label={`Baixar XML ${ev.codigoEvento}`}
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                              {canEdit && ev.status !== 'transmitido_confirmado' && (
                                <>
                                  <button
                                    type="button"
                                    data-testid={`dp-transmit-esocial-${ev.id}`}
                                    disabled={busyEventId === ev.id}
                                    onClick={() => handleValidateAndTransmit(ev)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <RefreshCw
                                      className={`h-3 w-3 ${busyEventId === ev.id ? 'animate-spin' : ''}`}
                                    />
                                    <span>Validar / Enviar</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setManualProtocolEvent(ev);
                                      setManualProtocolVal(ev.protocolo || '');
                                      setManualReciboVal(ev.recibo || '');
                                    }}
                                    className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                                  >
                                    Protocolo
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {section === 'encargos' && (
        <div className="space-y-5">
          {/* 1. Guias de Encargos (FGTS Digital, DCTFWeb, INSS, IRRF) */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Guias, Encargos Trabalhistas e Obrigações (FGTS Digital · DCTFWeb · INSS · IRRF)
                </h3>
                <p className="text-xs text-slate-500">
                  Geradas automaticamente ao fechar a folha mensal de cada empresa, já deduzindo Salário-Família e Salário-Maternidade na GPS/DCTFWeb.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Obrigação / Guia</th>
                    <th className="py-2.5 px-3">Empresa</th>
                    <th className="py-2.5 px-3">Órgão</th>
                    <th className="py-2.5 px-3">Vencimento</th>
                    <th className="py-2.5 px-3 text-right">Valor</th>
                    <th className="py-2.5 px-3">Situação</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {scopedCharges.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 px-4 text-center text-slate-500">
                        Feche a folha coletiva de uma empresa na aba Folha para gerar automaticamente as guias de FGTS Digital, DCTFWeb (INSS/IRRF) e eSocial S-1299.
                      </td>
                    </tr>
                  ) : (
                    scopedCharges.map((guide) => {
                      const companyName =
                        state.c.find((c) => c.id === guide.cli)?.nome || 'Empresa';
                      const meta = CHARGE_STATUS_LABELS[guide.status] || CHARGE_STATUS_LABELS.pendente;
                      return (
                        <tr
                          key={guide.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                        >
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {guide.titulo}
                            </div>
                            {guide.observacoes && (
                              <div className="text-[11px] text-slate-500">{guide.observacoes}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">{companyName}</td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                            {guide.orgao}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums">
                            {formatDate(guide.vencimento)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold">
                            {guide.valor > 0 ? brl(guide.valor) : 'Declaração'}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`font-semibold ${meta.tone}`}>{meta.label}</span>
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {guide.portalUrl && (
                                <a
                                  href={guide.portalUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                                >
                                  Portal <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                              {canEdit && guide.status !== 'paga' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateChargeStatus(
                                      guide,
                                      guide.status === 'pendente' ||
                                        guide.status === 'vencida' ||
                                        guide.status === 'calculada'
                                        ? 'gerada'
                                        : 'paga',
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white text-[11px] font-semibold hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  {guide.status === 'pendente' ||
                                  guide.status === 'vencida' ||
                                  guide.status === 'calculada'
                                    ? 'Marcar Gerada'
                                    : 'Confirmar Quitação'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* 2. Calendário Trabalhista Inteligente + Cotas Aprendiz & PCD */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                  <CalendarClock className="h-4 w-4 text-teal-600" />
                  <span>Calendário Trabalhista Inteligente ({smartCalendar.length} prazos)</span>
                </div>
                <span className="text-[11px] text-slate-500">Comp. {monthLabel(competencia)}</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-80 overflow-y-auto text-xs">
                {smartCalendar.length === 0 ? (
                  <div className="p-6 text-center text-slate-500">
                    Nenhum prazo crítico identificado para esta competência.
                  </div>
                ) : (
                  smartCalendar.map((ev) => (
                    <div key={ev.id} className="px-4 py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {ev.titulo}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {ev.empresaNome} · {ev.categoria} — {ev.detalhe}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-mono tabular-nums font-bold ${
                            ev.urgencia === 'vencido'
                              ? 'text-rose-600 dark:text-rose-400'
                              : ev.urgencia === 'hoje' || ev.urgencia === 'breve'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {formatDate(ev.data)}
                        </div>
                        <div className="text-[10px] uppercase tracking-wide text-slate-400">
                          {ev.urgencia === 'vencido'
                            ? 'Vencido'
                            : ev.urgencia === 'hoje'
                              ? 'Vence hoje'
                              : ev.urgencia === 'breve'
                                ? 'Em breve'
                                : 'Programado'}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <Scale className="h-4 w-4 text-teal-600" />
                <span>Obrigações Especiais — Cotas Legais</span>
              </div>
              {activeClient && specialObligations ? (
                <div className="space-y-3 text-xs">
                  <div className="text-[11px] text-slate-500">
                    Empresa analisada: <strong className="text-slate-800 dark:text-slate-200">{activeClient.nome}</strong> · {specialObligations.totalAtivos} vínculo(s) ativo(s)
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-white">
                        Cota Jovem Aprendiz (Art. 429 CLT)
                      </span>
                      <span
                        className={`font-semibold ${
                          specialObligations.aprendizEmConformidade
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {specialObligations.cotaAprendizMin === 0
                          ? 'Facultativa / Isenta'
                          : specialObligations.aprendizEmConformidade
                            ? 'Conforme'
                            : 'Abaixo da cota'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      Atuais: {specialObligations.aprendizesAtuais} · Mínimo legal (5%):{' '}
                      {specialObligations.cotaAprendizMin} · Máximo (15%):{' '}
                      {specialObligations.cotaAprendizMax}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      ME/EPP no Simples Nacional e MEI são dispensadas da cota obrigatória.
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-white">
                        Cota PCD / Reabilitados (Lei 8.213/91 Art. 93)
                      </span>
                      <span
                        className={`font-semibold ${
                          specialObligations.pcdEmConformidade
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {specialObligations.cotaPcdMin === 0
                          ? 'Dispensada (< 100)'
                          : specialObligations.pcdEmConformidade
                            ? 'Conforme'
                            : 'Pendente'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      Atuais: {specialObligations.pcdAtuais} · Exigido ({specialObligations.cotaPcdPercent}%):{' '}
                      {specialObligations.cotaPcdMin}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Obrigatória a partir de 100 empregados (2% a 5% conforme porte).
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Selecione uma empresa cliente acima para apurar as cotas legais de Aprendiz e PCD.
                </p>
              )}
            </section>
          </div>

          {/* 3. Reclamatórias Trabalhistas (S-2500 / S-2501) */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <Gavel className="h-4 w-4 text-teal-600" />
                <span>Processos e Reclamatórias Trabalhistas — eSocial S-2500 / S-2501 ({scopedProcesses.length})</span>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setProcOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" /> Registrar Processo
                </button>
              )}
            </div>

            {procOpen && canEdit && (
              <form
                onSubmit={handleCreateLaborProcess}
                className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs"
              >
                <div className="sm:col-span-3">
                  <FieldWithHint
                    label="Número do Processo (CNJ) *"
                    hint="Ex: 0000123-45.2026.5.14.0001"
                  >
                    <input
                      type="text"
                      required
                      value={procNumero}
                      onChange={(e) => setProcNumero(e.target.value)}
                      placeholder="0000000-00.2026.5.00.0000"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-3">
                  <FieldWithHint
                    label="Reclamante / Trabalhador *"
                    hint="Nome completo conforme ata ou sentença."
                  >
                    <input
                      type="text"
                      required
                      value={procReclamante}
                      onChange={(e) => setProcReclamante(e.target.value)}
                      placeholder="Nome do reclamante"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-2">
                  <FieldWithHint label="Tipo" hint="Natureza do processo">
                    <select
                      value={procTipo}
                      onChange={(e) => setProcTipo(e.target.value as HrLaborProcessRecord['tipo'])}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      {Object.entries(PROCESS_TYPE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-2">
                  <FieldWithHint label="Valor Condenação/Acordo (R$)" hint="Base p/ S-2501">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={procValor}
                      onChange={(e) => setProcValor(e.target.value)}
                      placeholder="0,00"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-2">
                  <FieldWithHint label="Data Decisão/Acordo" hint="Trânsito em julgado">
                    <input
                      type="date"
                      value={procData}
                      onChange={(e) => setProcData(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-4">
                  <FieldWithHint label="Vara do Trabalho / TRT" hint="Opcional para controle">
                    <input
                      type="text"
                      value={procVara}
                      onChange={(e) => setProcVara(e.target.value)}
                      placeholder="Ex: 1ª Vara do Trabalho de Cruzeiro do Sul"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-2">
                  <FieldWithHint label="Evento Principal" hint="S-2500 ou S-2501">
                    <select
                      value={procEvento}
                      onChange={(e) => setProcEvento(e.target.value as 'S-2500' | 'S-2501')}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="S-2500">S-2500 (Processo)</option>
                      <option value="S-2501">S-2501 (Tributos)</option>
                    </select>
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-4">
                  <FieldWithHint label="Observações / Parcelas" hint="Detalhes do acordo ou recolhimento">
                    <input
                      type="text"
                      value={procObs}
                      onChange={(e) => setProcObs(e.target.value)}
                      placeholder="Ex: Acordo em 3 parcelas, prazo S-2500 dia 15"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </FieldWithHint>
                </div>
                <div className="sm:col-span-2 flex items-end justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setProcOpen(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
                  >
                    Salvar
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500">
                    <th className="py-2 px-4">Processo / Vara</th>
                    <th className="py-2 px-3">Reclamante / Empresa</th>
                    <th className="py-2 px-3">Decisão / Valor</th>
                    <th className="py-2 px-3">Situação</th>
                    <th className="py-2 px-4 text-right">eSocial e Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {scopedProcesses.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 px-4 text-center text-slate-500">
                        Nenhum processo trabalhista registrado. Registre acordos ou decisões judiciais para controlar S-2500 e S-2501.
                      </td>
                    </tr>
                  ) : (
                    scopedProcesses.map((proc) => {
                      const compName = state.c.find((c) => c.id === proc.cli)?.nome || 'Empresa';
                      return (
                        <tr key={proc.id}>
                          <td className="py-2.5 px-4">
                            <div className="font-mono font-bold text-slate-900 dark:text-white">
                              {proc.numeroProcesso}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {PROCESS_TYPE_LABELS[proc.tipo]}
                              {proc.varaTrabalho ? ` · ${proc.varaTrabalho}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {proc.reclamanteNome}
                            </div>
                            <div className="text-[11px] text-slate-500">{compName}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums">
                            <div className="font-bold">{brl(proc.valorCondenacaoOuAcordo)}</div>
                            <div className="text-[11px] text-slate-500">
                              {formatDate(proc.dataDecisao)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <select
                              disabled={!canEdit}
                              value={proc.status}
                              onChange={(e) =>
                                handleUpdateProcessStatus(
                                  proc,
                                  e.target.value as HrLaborProcessRecord['status'],
                                )
                              }
                              aria-label={`Situação processo ${proc.numeroProcesso}`}
                              className="px-2 py-1 text-[11px] font-semibold rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                            >
                              {Object.entries(PROCESS_STATUS_LABELS).map(([k, v]) => (
                                <option key={k} value={k}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {canEdit && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleGenerateEvent('S-2500')}
                                    className="px-2 py-1 rounded border border-teal-300 dark:border-teal-700 text-teal-700 dark:text-teal-300 text-[11px] font-semibold hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer whitespace-nowrap"
                                  >
                                    Gerar S-2500
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleGenerateEvent('S-2501')}
                                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                                  >
                                    Gerar S-2501
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteProcess(proc)}
                                    aria-label={`Excluir processo ${proc.numeroProcesso}`}
                                    className="p-1.5 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* XML & Validation Inspection Modal */}
      <Modal
        open={Boolean(xmlModalEvent)}
        onClose={() => setXmlModalEvent(null)}
        title={`Evento ${xmlModalEvent?.codigoEvento || ''} — Validação e XML S-1.3`}
        maxWidthClass="max-w-3xl"
      >
        {xmlModalEvent && (
          <div className="space-y-3 text-xs">
            {xmlModalEvent.rejeicoes.length > 0 && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 space-y-1 text-rose-800 dark:text-rose-200">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4" /> Inconsistências / Rejeições
                </div>
                {xmlModalEvent.rejeicoes.map((r, i) => (
                  <div key={i}>• {r}</div>
                ))}
              </div>
            )}
            {xmlModalEvent.validacoes.length > 0 && (
              <div className="rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50/60 dark:bg-teal-950/30 p-3 space-y-1 text-teal-900 dark:text-teal-200">
                <div className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" /> Validações Aprovadas
                </div>
                {xmlModalEvent.validacoes.map((v, i) => (
                  <div key={i}>• {v}</div>
                ))}
              </div>
            )}
            <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-72">
              {xmlModalEvent.xmlPayload}
            </pre>
          </div>
        )}
      </Modal>

      {/* Register Official Government Protocol Modal */}
      <Modal
        open={Boolean(manualProtocolEvent)}
        onClose={() => setManualProtocolEvent(null)}
        title={`Registrar Protocolo Oficial — ${manualProtocolEvent?.codigoEvento || ''}`}
      >
        <div className="space-y-3 text-xs">
          <p className="text-slate-600 dark:text-slate-300">
            Informe o protocolo e o número do recibo emitidos oficialmente pelo Portal Web do eSocial após a transmissão com certificado digital.
          </p>
          <FieldWithHint
            label="Número do Protocolo Oficial *"
            hint="Copie exatamente o número de protocolo exibido no comprovante oficial do eSocial."
          >
            <input
              type="text"
              value={manualProtocolVal}
              onChange={(e) => setManualProtocolVal(e.target.value)}
              placeholder="Ex: 1.2.202612.0000000000184920142"
              className="w-full px-2.5 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
            />
          </FieldWithHint>
          <FieldWithHint
            label="Número do Recibo (opcional)"
            hint="Número definitivo de entrega do evento após processamento do lote."
          >
            <input
              type="text"
              value={manualReciboVal}
              onChange={(e) => setManualReciboVal(e.target.value)}
              placeholder="Ex: 1.1.0000000000998812"
              className="w-full px-2.5 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
            />
          </FieldWithHint>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setManualProtocolEvent(null)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSaveOfficialProtocol}
              className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
            >
              Confirmar Protocolo Oficial
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
