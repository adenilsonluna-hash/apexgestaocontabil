import { FormEvent, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Filter,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import {
  AppState,
  CompanyChecklistArea,
  CompanyChecklistItem,
  CompanyChecklistStatus,
  InformationVisibility,
} from '../types/apex';
import {
  buildCompanyChecklist,
  buildPortfolioChecklist,
  CHECKLIST_AREA_LABELS,
  CHECKLIST_STATUS_LABELS,
  ResolvedChecklistRow,
} from '../utils/companyChecklists';
import {
  CONFERENCE_LABELS,
  VISIBILITY_LABELS,
} from '../utils/governancePermissions';
import { formatDate, todayIso, uid } from '../utils/format';
import { Modal } from './Modal';

interface CompanyChecklistPanelProps {
  state: AppState;
  fixedClientId?: string;
  actorName?: string;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onOpenCompanyXray?: (clientId: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const STATUS_TEXT_COLOR: Record<CompanyChecklistStatus, string> = {
  atrasado: 'text-[#B03A2E] dark:text-[#FCA5A5]',
  aguardando_cliente: 'text-[#9A5B04] dark:text-[#FCD34D]',
  pendente: 'text-[#14366B] dark:text-[#8BB7F6]',
  em_andamento: 'text-[#0F5E7A] dark:text-[#67E8F9]',
  concluido: 'text-[#0E7A54] dark:text-[#34D399]',
};

export function CompanyChecklistPanel({
  state,
  fixedClientId,
  actorName = 'Administrador',
  onUpdateState,
  onOpenCompanyXray,
  onNotify,
}: CompanyChecklistPanelProps) {
  const today = todayIso();
  const [clientFilter, setClientFilter] = useState(fixedClientId || '');
  const [areaFilter, setAreaFilter] = useState<'' | CompanyChecklistArea>('');
  const [statusFilter, setStatusFilter] = useState<'' | CompanyChecklistStatus | 'abertos'>('abertos');
  const [search, setSearch] = useState('');

  // Modal for adding custom checklist/pending item
  const [modalOpen, setModalOpen] = useState(false);
  const [fClientId, setFClientId] = useState(fixedClientId || state.c[0]?.id || '');
  const [fArea, setFArea] = useState<CompanyChecklistArea>('documentos');
  const [fDescricao, setFDescricao] = useState('');
  const [fCompetencia, setFCompetencia] = useState(today.slice(0, 7));
  const [fPrazo, setFPrazo] = useState(today);
  const [fResponsavel, setFResponsavel] = useState(
    state.config.prest.contador || actorName,
  );
  const [fStatus, setFStatus] = useState<CompanyChecklistStatus>('pendente');
  const [fVisibilidade, setFVisibilidade] = useState<InformationVisibility>('compartilhado');

  const effectiveClientId = fixedClientId || clientFilter;

  const allRows = useMemo(() => {
    if (effectiveClientId) {
      const cli = state.c.find((c) => c.id === effectiveClientId);
      return cli ? buildCompanyChecklist(state, cli, today) : [];
    }
    return buildPortfolioChecklist(state, today);
  }, [state, effectiveClientId, today]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((row) => {
      if (areaFilter && row.area !== areaFilter) return false;
      if (statusFilter === 'abertos' && row.status === 'concluido') return false;
      if (statusFilter && statusFilter !== 'abertos' && row.status !== statusFilter) return false;
      if (q) {
        const hay = `${row.clientName} ${row.descricao} ${row.responsavel} ${row.competencia} ${CHECKLIST_AREA_LABELS[row.area]}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allRows, areaFilter, statusFilter, search]);

  const stats = useMemo(() => {
    const open = allRows.filter((r) => r.status !== 'concluido');
    return {
      total: allRows.length,
      abertos: open.length,
      atrasados: open.filter((r) => r.status === 'atrasado' || r.isOverdue).length,
      aguardandoCliente: open.filter((r) => r.status === 'aguardando_cliente').length,
      concluidos: allRows.filter((r) => r.status === 'concluido').length,
    };
  }, [allRows]);

  const upsertChecklistOverride = (
    row: ResolvedChecklistRow,
    patch: Partial<CompanyChecklistItem>,
    auditMsg: string,
  ) => {
    const updatedItem: CompanyChecklistItem = {
      id: row.id,
      clientId: row.clientId,
      area: row.area,
      descricao: row.descricao,
      competencia: row.competencia,
      prazo: row.prazo,
      responsavel: row.responsavel,
      status: row.status,
      regimeAplicavel: row.regimeAplicavel,
      origem: row.origem,
      visibilidade: row.visibilidade,
      conferencia: row.conferencia,
      cadastradoPor: row.cadastradoPor,
      ...patch,
      atualizadoPor: actorName,
      atualizadoEm: today,
    };

    onUpdateState((prev) => {
      const current = prev.companyChecklists || [];
      const exists = current.some((i) => i.id === updatedItem.id);
      return {
        ...prev,
        companyChecklists: exists
          ? current.map((i) => (i.id === updatedItem.id ? updatedItem : i))
          : [updatedItem, ...current],
      };
    }, auditMsg);
  };

  const handleStatusChange = (row: ResolvedChecklistRow, nextStatus: CompanyChecklistStatus) => {
    upsertChecklistOverride(
      row,
      {
        status: nextStatus,
        conferencia: nextStatus === 'concluido' ? 'conferido' : row.conferencia,
      },
      `Atualizou pendência "${row.descricao}" (${row.clientName}) para ${CHECKLIST_STATUS_LABELS[nextStatus]}`,
    );
    onNotify(`Situação atualizada para ${CHECKLIST_STATUS_LABELS[nextStatus]}.`, true);
  };

  const handleToggleConference = (row: ResolvedChecklistRow) => {
    const nextConf = row.conferencia === 'aprovado' ? 'conferido' : 'aprovado';
    upsertChecklistOverride(
      row,
      { conferencia: nextConf },
      `Marcou conferência de "${row.descricao}" (${row.clientName}) como ${CONFERENCE_LABELS[nextConf]}`,
    );
    onNotify(`Item marcado como ${CONFERENCE_LABELS[nextConf]}.`, true);
  };

  const handleCreateCustomItem = (e: FormEvent) => {
    e.preventDefault();
    const targetClientId = fixedClientId || fClientId;
    const client = state.c.find((c) => c.id === targetClientId);
    if (!client || !fDescricao.trim()) {
      onNotify('Selecione a empresa e informe a descrição da pendência.');
      return;
    }

    const newItem: CompanyChecklistItem = {
      id: `chk-${uid()}`,
      clientId: client.id,
      area: fArea,
      descricao: fDescricao.trim(),
      competencia: fCompetencia.trim() || today.slice(0, 7),
      prazo: fPrazo || undefined,
      responsavel: fResponsavel.trim() || actorName,
      status: fStatus,
      regimeAplicavel: client.regime || 'simples_nacional',
      origem: 'escritorio',
      visibilidade: fVisibilidade,
      conferencia: 'pendente_conferencia',
      cadastradoPor: actorName,
      atualizadoPor: actorName,
      atualizadoEm: today,
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        companyChecklists: [newItem, ...(prev.companyChecklists || [])],
      }),
      `Criou item no checklist (${CHECKLIST_AREA_LABELS[fArea]}) para ${client.nome}: ${newItem.descricao}`,
    );
    setModalOpen(false);
    setFDescricao('');
    onNotify('Pendência registrada no checklist da empresa.', true);
  };

  return (
    <div className="space-y-4">
      {/* Header & Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
            Pendências Abertas
          </div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
            {stats.abertos}
          </div>
        </div>
        <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
            Atrasadas
          </div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#B03A2E] dark:text-[#FCA5A5]">
            {stats.atrasados}
          </div>
        </div>
        <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
            Aguardando Cliente
          </div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#9A5B04] dark:text-[#FCD34D]">
            {stats.aguardandoCliente}
          </div>
        </div>
        <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
            Concluídas
          </div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#0E7A54] dark:text-[#34D399]">
            {stats.concluidos}
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <Filter className="h-4 w-4 text-[#4A5E7A] dark:text-[#9DB2CE] hidden sm:block" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar descrição, empresa, responsável..."
            className="flex-1 min-w-[180px] rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
          />
          {!fixedClientId && (
            <select
              aria-label="Filtrar checklist por empresa"
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs"
            >
              <option value="">Todas as empresas</option>
              {state.c
                .filter((c) => c.st !== 'inativo')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
            </select>
          )}
          <select
            aria-label="Filtrar checklist por área"
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value as '' | CompanyChecklistArea)}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs"
          >
            <option value="">Todas as áreas</option>
            {Object.entries(CHECKLIST_AREA_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar checklist por situação"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as '' | CompanyChecklistStatus | 'abertos')
            }
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs"
          >
            <option value="abertos">Somente pendentes</option>
            <option value="">Todos os status</option>
            {Object.entries(CHECKLIST_STATUS_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setFClientId(fixedClientId || clientFilter || state.c[0]?.id || '');
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-extrabold cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          Nova Pendência
        </button>
      </div>

      {/* Checklist Table */}
      <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-x-auto">
        {filteredRows.length > 0 ? (
          <table className="w-full text-xs border-collapse min-w-[820px]">
            <thead>
              <tr className="bg-[#F6F9FD] dark:bg-[#11223E] text-left font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                {!fixedClientId && <th className="px-3.5 py-2.5">Empresa / Regime</th>}
                <th className="px-3.5 py-2.5">Área</th>
                <th className="px-3.5 py-2.5">Descrição da Pendência</th>
                <th className="px-3.5 py-2.5">Competência</th>
                <th className="px-3.5 py-2.5">Prazo</th>
                <th className="px-3.5 py-2.5">Responsável</th>
                <th className="px-3.5 py-2.5">Situação</th>
                <th className="px-3.5 py-2.5 text-right">Conferência</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EEF7] dark:divide-[#192C4A]">
              {filteredRows.map((row) => (
                <tr key={row.id} className="hover:bg-[#F6F9FD] dark:hover:bg-[#132542]/50">
                  {!fixedClientId && (
                    <td className="px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenCompanyXray?.(row.clientId)}
                        className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:underline text-left cursor-pointer"
                      >
                        {row.clientName}
                      </button>
                      <div className="text-[11px] text-[#8A6512] dark:text-[#E5BD59] font-semibold">
                        {row.clientRegimeLabel}
                      </div>
                    </td>
                  )}
                  <td className="px-3.5 py-2.5 font-bold text-[#4A5E7A] dark:text-[#9DB2CE] whitespace-nowrap">
                    {CHECKLIST_AREA_LABELS[row.area]}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <div className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {row.descricao}
                    </div>
                    <div className="text-[10px] text-[#4A5E7A] dark:text-[#9DB2CE] mt-0.5">
                      {VISIBILITY_LABELS[row.visibilidade]} ·{' '}
                      {row.origem === 'cliente'
                        ? 'Alimentado pelo cliente'
                        : row.origem === 'automatico'
                          ? 'Regra do regime'
                          : 'Escritório'}
                    </div>
                  </td>
                  <td className="px-3.5 py-2.5 font-mono-num whitespace-nowrap">
                    {row.competencia}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono-num whitespace-nowrap">
                    <span
                      className={
                        row.isOverdue
                          ? 'font-extrabold text-[#B03A2E] dark:text-[#FCA5A5]'
                          : 'text-[#0A1D3B] dark:text-[#F1F5FB]'
                      }
                    >
                      {row.prazo ? formatDate(row.prazo) : '—'}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5 text-[#4A5E7A] dark:text-[#9DB2CE]">
                    {row.responsavel}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <select
                      aria-label={`Alterar situação de ${row.descricao}`}
                      value={row.status}
                      onChange={(e) =>
                        handleStatusChange(row, e.target.value as CompanyChecklistStatus)
                      }
                      className={`rounded-lg border border-[#DCE5F2] dark:border-[#243B5E] bg-white dark:bg-[#0A162B] px-2 py-1 text-[11px] font-extrabold ${STATUS_TEXT_COLOR[row.status]}`}
                    >
                      {Object.entries(CHECKLIST_STATUS_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleToggleConference(row)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold cursor-pointer ${
                        row.conferencia === 'aprovado'
                          ? 'text-[#0E7A54] dark:text-[#34D399]'
                          : 'text-[#8A6512] dark:text-[#E5BD59] hover:underline'
                      }`}
                    >
                      {row.conferencia === 'aprovado' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      )}
                      {CONFERENCE_LABELS[row.conferencia]}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="p-8 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE] flex flex-col items-center gap-2">
            <ClipboardCheck className="h-6 w-6 text-[#0E7A54] dark:text-[#34D399]" />
            <span>Nenhuma pendência encontrada para os filtros selecionados.</span>
          </div>
        )}
      </div>

      {/* Add Custom Checklist Modal */}
      <Modal
        open={modalOpen}
        title="Registrar Pendência no Checklist da Empresa"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleCreateCustomItem} className="space-y-3.5">
          {!fixedClientId && (
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Empresa *
              <select
                required
                value={fClientId}
                onChange={(e) => setFClientId(e.target.value)}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Área / Departamento
              <select
                value={fArea}
                onChange={(e) => setFArea(e.target.value as CompanyChecklistArea)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {Object.entries(CHECKLIST_AREA_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Visibilidade
              <select
                value={fVisibilidade}
                onChange={(e) => setFVisibilidade(e.target.value as InformationVisibility)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="compartilhado">Compartilhado com cliente</option>
                <option value="interno">Interno (somente escritório)</option>
                <option value="aguardando_aprovacao">Aguardando liberação</option>
              </select>
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Descrição da pendência *
            <input
              required
              value={fDescricao}
              onChange={(e) => setFDescricao(e.target.value)}
              placeholder="Ex.: Enviar extrato bancário consolidado de maio"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Competência
              <input
                value={fCompetencia}
                onChange={(e) => setFCompetencia(e.target.value)}
                placeholder="AAAA-MM"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Prazo
              <input
                type="date"
                value={fPrazo}
                onChange={(e) => setFPrazo(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono-num font-normal"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Situação inicial
              <select
                value={fStatus}
                onChange={(e) => setFStatus(e.target.value as CompanyChecklistStatus)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {Object.entries(CHECKLIST_STATUS_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Responsável
            <input
              value={fResponsavel}
              onChange={(e) => setFResponsavel(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-extrabold cursor-pointer"
            >
              Salvar Pendência
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
