import React, { useMemo, useState } from 'react';
import {
  Building2,
  Download,
  FileText,
  History,
  Search,
} from 'lucide-react';
import { AppState, Client, HrDocCategory, HrGeneratedDocHistory } from '../../types/apex';
import {
  DP_DOC_CATEGORY_LABELS,
  DP_DOCUMENT_LIBRARY_TEMPLATES,
  exportDpDocumentPdf,
  exportDpDocumentWordDoc,
  renderDpDocumentTemplate,
} from '../../utils/dpIntelligence';
import { formatDate, todayIso, uid } from '../../utils/format';
import { FieldWithHint, SectionGuideBanner } from './DpFieldHelp';

interface DpDocumentsLibraryTabProps {
  state: AppState;
  selectedClient?: Client;
  actorName: string;
  onUpdateState: (updater: (prev: AppState) => AppState) => void;
  onLogAudit: (acao: string, modulo: 'documento', detalhes: string, cliId?: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const triggerDownload = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
};

export const DpDocumentsLibraryTab: React.FC<DpDocumentsLibraryTabProps> = ({
  state,
  selectedClient,
  actorName,
  onUpdateState,
  onLogAudit,
  onNotify,
}) => {
  const [catFilter, setCatFilter] = useState<'todas' | HrDocCategory>('todas');
  const [search, setSearch] = useState('');
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [selectedTplId, setSelectedTplId] = useState(DP_DOCUMENT_LIBRARY_TEMPLATES[0].id);
  const [customBody, setCustomBody] = useState<string | null>(null);

  const companyEmployees = useMemo(() => {
    if (!selectedClient) return [];
    return (state.hrEmployees || [])
      .filter((e) => e.cli === selectedClient.id)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [state.hrEmployees, selectedClient]);

  const activeEmp =
    companyEmployees.find((e) => e.id === selectedEmpId) || companyEmployees[0];

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return DP_DOCUMENT_LIBRARY_TEMPLATES.filter((t) => {
      if (catFilter !== 'todas' && t.categoria !== catFilter) return false;
      if (!q) return true;
      return (
        t.titulo.toLowerCase().includes(q) ||
        t.descricaoCurta.toLowerCase().includes(q) ||
        t.baseLegal.toLowerCase().includes(q)
      );
    });
  }, [catFilter, search]);

  const activeTpl =
    DP_DOCUMENT_LIBRARY_TEMPLATES.find((t) => t.id === selectedTplId) ||
    DP_DOCUMENT_LIBRARY_TEMPLATES[0];

  const autoFilledBody = useMemo(() => {
    if (!selectedClient) return '';
    return renderDpDocumentTemplate(activeTpl, selectedClient, activeEmp, state.config.prest);
  }, [activeTpl, selectedClient, activeEmp, state.config.prest]);

  const effectiveBody = customBody !== null ? customBody : autoFilledBody;

  const history = useMemo(() => {
    if (!selectedClient) return [];
    return (state.hrGeneratedDocs || []).filter((d) => d.cli === selectedClient.id).slice(0, 12);
  }, [state.hrGeneratedDocs, selectedClient]);

  if (!selectedClient) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <Building2 className="mx-auto mb-2 h-8 w-8 text-slate-400" />
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Selecione uma empresa cliente acima para gerar documentos trabalhistas preenchidos automaticamente.
        </p>
      </div>
    );
  }

  const recordHistory = (formato: 'pdf' | 'doc') => {
    const rec: HrGeneratedDocHistory = {
      id: uid(),
      cli: selectedClient.id,
      employeeId: activeEmp?.id,
      funcionarioNome: activeEmp?.nome,
      categoria: activeTpl.categoria,
      templateId: activeTpl.id,
      titulo: activeTpl.titulo,
      formato,
      geradoPor: actorName,
      geradoEm: todayIso(),
    };
    onUpdateState((prev) => ({
      ...prev,
      hrGeneratedDocs: [rec, ...(prev.hrGeneratedDocs || [])].slice(0, 200),
    }));
    onLogAudit(
      `Documento trabalhista emitido (${formato.toUpperCase()}): ${activeTpl.titulo}`,
      'documento',
      `${selectedClient.nome}${activeEmp ? ` · ${activeEmp.nome}` : ''}`,
      selectedClient.id,
    );
  };

  const handleDownloadPdf = () => {
    const { blob, filename } = exportDpDocumentPdf({
      titulo: activeTpl.titulo,
      baseLegal: activeTpl.baseLegal,
      conteudo: effectiveBody,
      client: selectedClient,
      employee: activeEmp,
      provider: state.config.prest,
    });
    triggerDownload(blob, filename);
    recordHistory('pdf');
    onNotify(`PDF "${activeTpl.titulo}" gerado com sucesso.`, 'success');
  };

  const handleDownloadWord = () => {
    const { blob, filename } = exportDpDocumentWordDoc({
      titulo: activeTpl.titulo,
      baseLegal: activeTpl.baseLegal,
      conteudo: effectiveBody,
      client: selectedClient,
      employee: activeEmp,
      provider: state.config.prest,
    });
    triggerDownload(blob, filename);
    recordHistory('doc');
    onNotify(`Arquivo Word editável (.doc) "${activeTpl.titulo}" baixado.`, 'success');
  };

  return (
    <div className="space-y-4">
      <SectionGuideBanner
        title={`Biblioteca Completa de Documentos Trabalhistas — ${selectedClient.nome}`}
        description="Escolha qualquer modelo (Admissão, Contrato, Rescisão, Declarações ou SST): os dados da empresa e do colaborador já vêm preenchidos e você pode editar antes de baixar em PDF ou Word (.doc)."
        tip="Para Holerites, Folha Completa, Recibo de Férias e TRCT nos 3 modelos contábeis, use também as abas Folha e Férias/Rescisões."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Catalog */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <FieldWithHint label="Filtrar por Categoria" hint="Separa modelos por fase do contrato.">
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value as typeof catFilter)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="todas">Todas ({DP_DOCUMENT_LIBRARY_TEMPLATES.length})</option>
                {Object.entries(DP_DOC_CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </FieldWithHint>
            <FieldWithHint label="Buscar Modelo" hint="Digite termo como 'experiência', 'EPI', 'aviso'.">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar..."
                  className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-2.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </FieldWithHint>
          </div>

          <div className="max-h-[460px] space-y-1.5 overflow-y-auto pr-1">
            {filteredTemplates.map((tpl) => {
              const selected = tpl.id === activeTpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setSelectedTplId(tpl.id);
                    setCustomBody(null);
                  }}
                  className={`w-full rounded-lg border p-2.5 text-left transition ${
                    selected
                      ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/40'
                      : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-400">
                      {DP_DOC_CATEGORY_LABELS[tpl.categoria]}
                    </span>
                    <span className="text-[10px] text-slate-400">{tpl.baseLegal.split('·')[0]}</span>
                  </div>
                  <p className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-white">
                    {tpl.titulo}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {tpl.descricaoCurta}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Auto-filled Preview + Editor + Export */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldWithHint
              label="Colaborador para Preenchimento Automático"
              hint="Nome, CPF, cargo, CBO, salário e admissão entram automaticamente no texto."
            >
              <select
                value={activeEmp?.id || ''}
                onChange={(e) => {
                  setSelectedEmpId(e.target.value);
                  setCustomBody(null);
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                {companyEmployees.length === 0 ? (
                  <option value="">Sem colaborador cadastrado</option>
                ) : (
                  companyEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.nome} — {emp.cargo}
                    </option>
                  ))
                )}
              </select>
            </FieldWithHint>
            <div className="flex flex-wrap items-end justify-end gap-2">
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-700"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar PDF
              </button>
              <button
                type="button"
                onClick={handleDownloadWord}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
              >
                <FileText className="h-3.5 w-3.5" />
                Baixar Word (.doc)
              </button>
            </div>
          </div>

          <FieldWithHint
            label={`Conteúdo Editável — ${activeTpl.titulo}`}
            hint={`Base Legal: ${activeTpl.baseLegal}. Você pode ajustar qualquer texto livremente antes de baixar.`}
          >
            <textarea
              rows={13}
              value={effectiveBody}
              onChange={(e) => setCustomBody(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50/50 p-3 font-mono text-xs leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </FieldWithHint>

          {history.length > 0 && (
            <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
              <h5 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                <History className="h-3.5 w-3.5" />
                Últimos Documentos Emitidos ({selectedClient.nome})
              </h5>
              <div className="space-y-1">
                {history.slice(0, 5).map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400"
                  >
                    <span className="truncate">
                      <strong className="uppercase text-sky-700 dark:text-sky-400">{h.formato}</strong> ·{' '}
                      {h.titulo}
                      {h.funcionarioNome ? ` (${h.funcionarioNome})` : ''}
                    </span>
                    <span className="shrink-0 font-mono text-[10px]">
                      {formatDate(h.geradoEm)} · {h.geradoPor}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
