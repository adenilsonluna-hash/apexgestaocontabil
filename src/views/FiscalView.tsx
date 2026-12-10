import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellPlus,
  Calculator,
  FileCode2,
  FileText,
  FileUp,
  FolderOpen,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AppState,
  ClientAreaSubView,
  FiscalInvoice,
  FiscalInvoiceDirection,
  FiscalInvoiceModel,
  FiscalSubView,
  TaxObligationReminder,
} from '../types/apex';
import { getDocCategory } from '../utils/finance';
import {
  calculateMonthlyTaxApuracao,
  createSampleFiscalXmlFiles,
  parseFiscalXmlContent,
} from '../utils/fiscalXml';
import { brl, formatDate, monthLabel, todayIso, uid } from '../utils/format';
import { TAX_REGIME_LABELS, TAX_REGIME_SHORT_LABELS } from '../utils/regimeObligations';
import { ClientTaxAlertsBanner, ClientTaxRemindersPanel } from '../components/ClientTaxRemindersPanel';
import { DashboardTaxAlertsPanel } from '../components/DashboardTaxAlertsPanel';
import { PreviewTarget } from '../components/FilePreviewModal';
import { InventoryBookWorkspace } from '../components/InventoryBookWorkspace';
import { ConfirmDeleteModal, Modal } from '../components/Modal';
import { RegimeComplianceWorkspace } from '../components/RegimeComplianceWorkspace';
import { KpiCard, StatusLabel } from '../components/StatusBadge';
import { UnifiedReportModal } from '../components/UnifiedReportModal';
import { isSelfOfficeClient } from '../utils/selfOfficeClient';

interface FiscalViewProps {
  state: AppState;
  activeClientId: string;
  requestedSubTab?: FiscalSubView;
  onSelectClient: (clientId: string) => void;
  canDelete: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNavigateClientArea?: (clientId: string, subTab?: ClientAreaSubView) => void;
  onNavigateTaxConfig?: () => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function FiscalView({
  state,
  activeClientId,
  requestedSubTab,
  onSelectClient,
  canDelete,
  onUpdateState,
  onNavigateClientArea,
  onNavigateTaxConfig,
  onPreviewFile,
  onNotify,
}: FiscalViewProps) {
  const today = todayIso();
  const [subTab, setSubTab] = useState<FiscalSubView>(requestedSubTab || 'notas');

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
    }
  }, [requestedSubTab]);
  const [localClientId, setLocalClientId] = useState<string>(
    activeClientId || state.c[0]?.id || '',
  );
  const [competencia, setCompetencia] = useState<string>(today.slice(0, 7));
  const [dirFilter, setDirFilter] = useState<'' | FiscalInvoiceDirection>('');
  const [modelFilter, setModelFilter] = useState<'' | FiscalInvoiceModel>('');
  const [search, setSearch] = useState('');
  const [detailInvoice, setDetailInvoice] = useState<FiscalInvoice | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FiscalInvoice | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const xmlInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeClientId) {
      setLocalClientId(activeClientId);
    } else if (!localClientId && state.c[0]?.id) {
      setLocalClientId(state.c[0].id);
    }
  }, [activeClientId, localClientId, state.c]);

  const currentClient =
    state.c.find((c) => c.id === localClientId) || state.c[0] || null;
  const effectiveClientId = currentClient?.id || '';
  const clientRegime = currentClient?.regime || 'simples_nacional';

  const handleChangeClient = (id: string) => {
    setLocalClientId(id);
    onSelectClient(id);
  };

  const clientInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (state.fiscalInvoices || [])
      .filter((inv) => {
        if (inv.cli !== effectiveClientId) return false;
        if (competencia && inv.competencia !== competencia) return false;
        if (dirFilter && inv.direcao !== dirFilter) return false;
        if (modelFilter && inv.modeloXml !== modelFilter) return false;
        if (q) {
          const hay = `${inv.numero} ${inv.emitenteNome} ${inv.destinatarioNome} ${inv.chaveAcesso || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.dataEmissao.localeCompare(a.dataEmissao));
  }, [state.fiscalInvoices, effectiveClientId, competencia, dirFilter, modelFilter, search]);

  const apuracao = useMemo(
    () =>
      effectiveClientId
        ? calculateMonthlyTaxApuracao(
            state.fiscalInvoices || [],
            effectiveClientId,
            clientRegime,
            competencia,
          )
        : null,
    [state.fiscalInvoices, effectiveClientId, clientRegime, competencia],
  );

  const importXmlPayloads = (items: Array<{ filename: string; content: string }>) => {
    if (!currentClient) return;
    const existingKeys = new Set(
      (state.fiscalInvoices || [])
        .filter((i) => i.cli === currentClient.id)
        .map((i) => (i.chaveAcesso ? i.chaveAcesso : `${i.modeloXml}-${i.numero}-${i.dataEmissao}`)),
    );

    const parsedList: FiscalInvoice[] = [];
    let ignoredCount = 0;
    let duplicateCount = 0;

    for (const item of items) {
      const inv = parseFiscalXmlContent(item.content, {
        clientId: currentClient.id,
        clientDoc: currentClient.doc,
        filename: item.filename,
        today,
      });
      if (!inv) {
        ignoredCount += 1;
        continue;
      }
      const key = inv.chaveAcesso ? inv.chaveAcesso : `${inv.modeloXml}-${inv.numero}-${inv.dataEmissao}`;
      if (existingKeys.has(key)) {
        duplicateCount += 1;
        continue;
      }
      existingKeys.add(key);
      parsedList.push(inv);
    }

    if (parsedList.length === 0) {
      if (duplicateCount > 0) {
        onNotify(`Todas as ${duplicateCount} nota(s) selecionada(s) já estavam importadas.`);
      } else {
        onNotify('Nenhum XML válido de NF-e ou NFS-e identificado.');
      }
      return;
    }

    onUpdateState(
      (prev) => ({
        ...prev,
        fiscalInvoices: [...parsedList, ...(prev.fiscalInvoices || [])],
      }),
      `Importou ${parsedList.length} XML(s) fiscal(is) para ${currentClient.nome}`,
    );

    const firstComp = parsedList[0]?.competencia;
    if (firstComp) setCompetencia(firstComp);
    onNotify(
      `${parsedList.length} nota(s) XML importada(s)${duplicateCount ? ` · ${duplicateCount} duplicada(s) ignorada(s)` : ''}${ignoredCount ? ` · ${ignoredCount} inválida(s)` : ''}.`,
      true,
    );
  };

  const handleBatchXmlFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;
    const payloads = await Promise.all(
      files.map(async (f) => ({ filename: f.name, content: await f.text() })),
    );
    importXmlPayloads(payloads);
    e.target.value = '';
  };

  const handleLoadSampleXmls = () => {
    if (!currentClient) return;
    const samples = createSampleFiscalXmlFiles(currentClient.nome, currentClient.doc, today);
    importXmlPayloads(samples);
  };

  const handleRegisterTaxRemindersFromApuracao = () => {
    if (!currentClient || !apuracao) return;
    const activeLines = apuracao.lines.filter((l) => l.valorAPagar > 0);
    if (activeLines.length === 0) {
      onNotify('Não há tributos apurados com saldo a pagar neste mês.');
      return;
    }

    const created: TaxObligationReminder[] = [];
    for (const line of activeLines) {
      const codeMatch = line.tributo.split(' ')[0].toUpperCase();
      const alreadyExists = (state.taxReminders || []).some(
        (r) =>
          r.cli === currentClient.id &&
          r.codigo.toUpperCase() === codeMatch &&
          Math.abs((r.valorEstimado || 0) - line.valorAPagar) < 0.01,
      );
      if (alreadyExists) continue;

      const dia =
        codeMatch.includes('DAS') || codeMatch.includes('FGTS')
          ? 20
          : codeMatch.includes('PIS') || codeMatch.includes('COFINS')
            ? 25
            : codeMatch.includes('ISS')
              ? 10
              : 30;

      created.push({
        id: uid(),
        cli: currentClient.id,
        codigo: codeMatch,
        nome: `${line.tributo} (${monthLabel(apuracao.competencia)})`,
        diaVencimento: dia,
        antecedenciaDias: 5,
        valorEstimado: line.valorAPagar,
        ativo: true,
        competenciasPagas: [],
        observacao: `Apurado via XMLs de ${monthLabel(apuracao.competencia)} — ${line.observacao}`,
      });
    }

    if (created.length === 0) {
      onNotify('Os alertas/guias desta apuração já estão cadastrados na agenda de impostos.', true);
      return;
    }

    onUpdateState(
      (prev) => ({
        ...prev,
        taxReminders: [...created, ...(prev.taxReminders || [])],
      }),
      `Registrou ${created.length} guia(s) apurada(s) de ${monthLabel(apuracao.competencia)} para ${currentClient.nome}`,
    );
    onNotify(`${created.length} guia(s) registrada(s) na agenda de impostos com alertas no Dashboard.`, true);
  };

  if (!currentClient) {
    return (
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
        Cadastre ao menos uma empresa cliente para utilizar o Módulo Fiscal (Leitor XML e Apuração).
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Batch XML Importer Bar */}
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0 max-w-full">
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] flex items-center gap-2 min-w-0 max-w-full">
            <span className="shrink-0">Empresa:</span>
            <select
              aria-label="Selecionar empresa módulo fiscal"
              value={effectiveClientId}
              onChange={(e) => handleChangeClient(e.target.value)}
              className="min-w-0 max-w-full flex-1 sm:flex-none rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate"
            >
              {state.c.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome} ({TAX_REGIME_SHORT_LABELS[c.regime || 'simples_nacional']})
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] flex items-center gap-2">
            <span>Competência:</span>
            <input
              type="month"
              value={competencia}
              onChange={(e) => setCompetencia(e.target.value)}
              aria-label="Competência fiscal"
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1 text-xs font-bold"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="fiscal-unified-report-btn"
            onClick={() => setReportModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0D7B7B] cursor-pointer whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-[#0D7B7B] dark:text-[#5EEAD4]" />
            Relatório PDF
          </button>
          <button
            type="button"
            onClick={handleLoadSampleXmls}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-2 text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
            Carregar NF-e / NFS-e de exemplo
          </button>
          <button
            type="button"
            onClick={() => xmlInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
          >
            <FileUp className="h-3.5 w-3.5" />
            Importar XMLs em lote
          </button>
          <input
            ref={xmlInputRef}
            type="file"
            multiple
            accept=".xml"
            onChange={handleBatchXmlFiles}
            className="hidden"
          />
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="inline-flex flex-wrap rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
        {(
          [
            ['notas', `Notas Fiscais · XML (${clientInvoices.length})`],
            ['apuracao', `Apuração Mensal · ${TAX_REGIME_SHORT_LABELS[clientRegime]}`],
            ['regimes', 'Obrigações por Regime'],
            ['inventario', 'Livro de Inventário'],
            ['guias', 'Guias e Obrigações'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              subTab === id
                ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* KPIs */}
      {apuracao && (subTab === 'notas' || subTab === 'apuracao') && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard
            title="Faturamento (Saídas)"
            value={brl(apuracao.totalFaturamentoSaida)}
            subtitle={`${apuracao.notasSaidaCount} NF(s) emitida(s)`}
            accentColor="#0E7A4F"
          />
          <KpiCard
            title="Entradas / Compras"
            value={brl(apuracao.totalComprasEntrada)}
            subtitle={`${apuracao.notasEntradaCount} NF(s) de entrada`}
            accentColor="#0B1F40"
          />
          <KpiCard
            title="Impostos Estimados no Mês"
            value={brl(apuracao.totalTributosEstimados)}
            subtitle={TAX_REGIME_SHORT_LABELS[clientRegime]}
            accentColor="#B03A2E"
          />
          <KpiCard
            title="Carga Tributária Efetiva"
            value={
              apuracao.totalFaturamentoSaida > 0
                ? `${((apuracao.totalTributosEstimados / apuracao.totalFaturamentoSaida) * 100).toFixed(1)}%`
                : '0,0%'
            }
            subtitle={monthLabel(competencia)}
            accentColor="#C9A23A"
          />
        </div>
      )}

      {/* SUB-TAB 1: XML INVOICES TABLE */}
      {subTab === 'notas' && (
        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileCode2 className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Documentos Fiscais Eletrônicos (NF-e e NFS-e)
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Número, emitente ou chave..."
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
              />
              <select
                value={dirFilter}
                onChange={(e) => setDirFilter(e.target.value as '' | FiscalInvoiceDirection)}
                aria-label="Filtrar direção da nota"
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="">Todas as notas (Compras e Vendas)</option>
                <option value="saida">Saídas (Faturamento)</option>
                <option value="entrada">Entradas (Compras)</option>
              </select>
              <select
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value as '' | FiscalInvoiceModel)}
                aria-label="Filtrar modelo XML"
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="">NF-e e NFS-e</option>
                <option value="NFe">NF-e (Mercadorias)</option>
                <option value="NFSe">NFS-e (Serviços)</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            {clientInvoices.length > 0 ? (
              <table className="w-full text-xs border-collapse min-w-[780px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-2.5">Modelo / Nº</th>
                    <th className="px-4 py-2.5">Emissão</th>
                    <th className="px-4 py-2.5">Operação</th>
                    <th className="px-4 py-2.5">Emitente / Tomador</th>
                    <th className="px-4 py-2.5 text-right">Impostos no XML</th>
                    <th className="px-4 py-2.5 text-right">Valor Total</th>
                    <th className="px-4 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {clientInvoices.map((inv) => {
                    const taxSum = inv.vICMS + inv.vIPI + inv.vPIS + inv.vCOFINS + inv.vISS;
                    return (
                      <tr key={inv.id} className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40">
                        <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">
                          <div className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                            {inv.modeloXml} {inv.numero}
                          </div>
                          {inv.cfop && (
                            <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                              CFOP {inv.cfop}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">
                          {formatDate(inv.dataEmissao)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <StatusLabel
                            tone={inv.direcao === 'saida' ? 'success' : 'neutral'}
                            label={inv.direcao === 'saida' ? 'Saída (Venda/Serv.)' : 'Entrada (Compra)'}
                            showCheck={inv.direcao === 'saida'}
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                            {inv.direcao === 'saida' ? inv.destinatarioNome : inv.emitenteNome}
                          </div>
                          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                            {inv.naturezaOperacao || inv.arquivoNome || '—'}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num whitespace-nowrap">
                          <div className="font-semibold">{brl(taxSum)}</div>
                          <div className="text-[10px] text-[#4B5A73] dark:text-[#B3BFD3]">
                            {[
                              inv.vICMS > 0 ? `ICMS ${brl(inv.vICMS)}` : '',
                              inv.vISS > 0 ? `ISS ${brl(inv.vISS)}` : '',
                              inv.vPIS + inv.vCOFINS > 0
                                ? `PIS/COF ${brl(inv.vPIS + inv.vCOFINS)}`
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || 'Sem destaque'}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num font-extrabold whitespace-nowrap">
                          {brl(inv.valorTotal)}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => setDetailInvoice(inv)}
                            className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                          >
                            Detalhes XML
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(inv)}
                              className="p-1 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] cursor-pointer"
                              title="Excluir nota"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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
                Nenhum arquivo XML de NF-e ou NFS-e encontrado para {monthLabel(competencia)}. Use "Importar XMLs em lote" acima.
              </div>
            )}
          </div>
        </section>
      )}

      {/* SUB-TAB 2: PAINEL DE APURAÇÃO MENSAL DE IMPOSTOS */}
      {subTab === 'apuracao' && apuracao && (
        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
                <Calculator className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
                Apuração Fiscal Consolidada — {TAX_REGIME_LABELS[clientRegime]}
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                Competência {monthLabel(competencia)} · Cálculo automático sobre as notas XML importadas para {currentClient.nome}.
              </p>
            </div>

            <button
              type="button"
              onClick={handleRegisterTaxRemindersFromApuracao}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-3.5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
            >
              <BellPlus className="h-3.5 w-3.5" />
              Registrar guias na Agenda de Impostos
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
            <table className="w-full text-xs border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                  <th className="px-4 py-2.5">Tributo / Guia</th>
                  <th className="px-4 py-2.5 text-right">Base de Cálculo</th>
                  <th className="px-4 py-2.5">Alíquota / Regra</th>
                  <th className="px-4 py-2.5 text-right">Débito</th>
                  <th className="px-4 py-2.5 text-right">Crédito</th>
                  <th className="px-4 py-2.5 text-right">Valor a Recolher</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                {apuracao.lines.map((line) => (
                  <tr key={line.tributo} className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40">
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {line.tributo}
                      </div>
                      <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                        {line.observacao}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num">
                      {brl(line.baseCalculo)}
                    </td>
                    <td className="px-4 py-2.5 font-mono-num">{line.aliquotaLabel}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">
                      {brl(line.valorDebito)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
                      {line.valorCredito > 0 ? brl(line.valorCredito) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-extrabold text-[#B03A2E] dark:text-[#F07B6E]">
                      {brl(line.valorAPagar)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-[#0B1F40] text-white font-extrabold">
                  <td className="px-4 py-2.5" colSpan={5}>
                    TOTAL ESTIMADO DE TRIBUTOS A RECOLHER ({monthLabel(competencia)})
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-num">
                    {brl(apuracao.totalTributosEstimados)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SUB-TAB 3: OBRIGAÇÕES POR REGIME (MEI CGSN / PGDAS-D / PRESUMIDO) */}
      {subTab === 'regimes' && (
        <RegimeComplianceWorkspace
          state={state}
          client={currentClient}
          competencia={competencia}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {/* SUB-TAB 4: LIVRO DE REGISTRO DE INVENTÁRIO (MODELO 7 / BLOCO H) */}
      {subTab === 'inventario' && (
        <InventoryBookWorkspace
          state={state}
          client={currentClient}
          canDelete={canDelete}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {/* SUB-TAB 5: GUIAS, OBRIGAÇÕES E ALERTAS FISCAIS */}
      {subTab === 'guias' && (
        <div className="space-y-4">
          <ClientTaxAlertsBanner
            state={state}
            client={currentClient}
            today={today}
            onUpdateState={onUpdateState}
            onNavigateGuides={
              onNavigateClientArea ? () => onNavigateClientArea(effectiveClientId, 'guias') : undefined
            }
            onNotify={onNotify}
          />

          <ClientTaxRemindersPanel
            state={state}
            client={currentClient}
            today={today}
            canDelete={canDelete}
            onUpdateState={onUpdateState}
            onNotify={onNotify}
          />

          <DashboardTaxAlertsPanel
            state={state}
            today={today}
            onUpdateState={onUpdateState}
            onNavigateTaxConfig={onNavigateTaxConfig}
            onNavigateClientArea={
              onNavigateClientArea
                ? (cid, sub) => onNavigateClientArea(cid || effectiveClientId, sub)
                : undefined
            }
            onNotify={onNotify}
          />

          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Guias emitidas para {currentClient.nome}
                </h3>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Acompanhe os vencimentos das guias já anexadas na Área do Cliente.
                </p>
              </div>
              {onNavigateClientArea && (
                <button
                  type="button"
                  onClick={() => onNavigateClientArea(effectiveClientId, 'guias')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Abrir guias na Área do Cliente
                </button>
              )}
            </div>

            {(() => {
              const clientGuides = (state.d || [])
                .filter((d) => d.cli === effectiveClientId && getDocCategory(d) === 'guia')
                .sort((a, b) => (b.venc || b.data || '').localeCompare(a.venc || a.data || ''));

              if (clientGuides.length === 0) {
                return (
                  <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                    Nenhuma guia de pagamento emitida para esta empresa ainda.
                  </div>
                );
              }

              return (
                <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {clientGuides.slice(0, 12).map((g) => (
                    <div
                      key={g.id}
                      className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                          {g.nome}
                        </div>
                        <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                          {g.ref ? `Ref.: ${g.ref}` : 'Sem referência'}
                          {g.venc ? ` · Venc.: ${formatDate(g.venc)}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {Number(g.valor || 0) > 0 && (
                          <span className="font-mono-num font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                            {brl(Number(g.valor || 0))}
                          </span>
                        )}
                        <StatusLabel
                          tone={g.gst === 'g' ? 'success' : 'warning'}
                          label={g.gst === 'g' ? 'Paga' : 'Em aberto'}
                          showCheck={g.gst === 'g'}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </section>
        </div>
      )}

      {/* XML DETAILS MODAL */}
      <Modal
        open={Boolean(detailInvoice)}
        title={
          detailInvoice
            ? `Detalhes Fiscais — ${detailInvoice.modeloXml} ${detailInvoice.numero}`
            : ''
        }
        onClose={() => setDetailInvoice(null)}
        maxWidthClass="max-w-xl"
      >
        {detailInvoice && (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Modelo / Série:</span>{' '}
                <strong>
                  {detailInvoice.modeloXml} · Série {detailInvoice.serie || '—'}
                </strong>
              </div>
              <div className="font-mono-num">
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Emissão:</span>{' '}
                <strong>{formatDate(detailInvoice.dataEmissao)}</strong>
              </div>
              <div className="sm:col-span-2">
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Emitente:</span>{' '}
                <strong>{detailInvoice.emitenteNome}</strong> ({detailInvoice.emitenteDoc || '—'})
              </div>
              <div className="sm:col-span-2">
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Destinatário / Tomador:</span>{' '}
                <strong>{detailInvoice.destinatarioNome}</strong> (
                {detailInvoice.destinatarioDoc || '—'})
              </div>
              {detailInvoice.chaveAcesso && (
                <div className="sm:col-span-2 font-mono-num break-all">
                  <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Chave / Protocolo:</span>{' '}
                  {detailInvoice.chaveAcesso}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[
                ['Valor Total NF', detailInvoice.valorTotal],
                ['ICMS', detailInvoice.vICMS],
                ['IPI', detailInvoice.vIPI],
                ['PIS', detailInvoice.vPIS],
                ['COFINS', detailInvoice.vCOFINS],
                ['ISS', detailInvoice.vISS],
              ].map(([lbl, val]) => (
                <div
                  key={String(lbl)}
                  className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] p-2.5"
                >
                  <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">{lbl}</div>
                  <div className="font-mono-num font-extrabold text-sm">
                    {brl(Number(val) || 0)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={
          deleteTarget
            ? `Excluir o registro fiscal da ${deleteTarget.modeloXml} nº ${deleteTarget.numero}?`
            : undefined
        }
        onConfirm={() => {
          if (!deleteTarget) return;
          onUpdateState(
            (prev) => ({
              ...prev,
              fiscalInvoices: (prev.fiscalInvoices || []).filter(
                (i) => i.id !== deleteTarget.id,
              ),
            }),
            `Excluiu XML ${deleteTarget.modeloXml} nº ${deleteTarget.numero}`,
          );
          setDeleteTarget(null);
          onNotify('Nota fiscal removida.', true);
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      <UnifiedReportModal
        open={reportModalOpen}
        state={state}
        reportKey={
          subTab === 'inventario'
            ? 'est_inventario'
            : subTab === 'guias' || subTab === 'regimes'
              ? 'fiscal_obrigacoes'
              : 'fiscal_notas'
        }
        context={
          currentClient
            ? isSelfOfficeClient(currentClient)
              ? 'apex_proprio'
              : 'escritorio_em_nome_cliente'
            : 'escritorio_interno'
        }
        targetClientId={effectiveClientId || undefined}
        allowCompanySwitch
        actorName={state.config.prest.contador || state.config.prest.nome}
        onClose={() => setReportModalOpen(false)}
        onUpdateState={onUpdateState}
        onPreviewFile={onPreviewFile}
        onNotify={onNotify}
      />
    </div>
  );
}
