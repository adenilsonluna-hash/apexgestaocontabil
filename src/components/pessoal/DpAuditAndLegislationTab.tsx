import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  History,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { AppState, PessoalSubView } from '../../types/apex';
import { DP_LEGISLATION_TABLES_REFERENCE } from '../../utils/dpCalculations';
import { runDpComplianceAudit } from '../../utils/dpIntelligence';
import {
  DP_LEGISLATION_VIGENCIAS,
  DP_RULES_CHANGE_HISTORY,
  resolveDpRulesForCompetencia,
} from '../../utils/dpRulesEngine';
import { brl, formatDate, monthLabel, todayIso } from '../../utils/format';
import { resolveStaffPermissions } from '../../utils/finance';
import { resolveUserAllowedModules, ROLE_SHORT_LABELS } from '../../utils/teamAccess';
import { FieldWithHint, SectionGuideBanner } from './DpFieldHelp';

interface DpAuditAndLegislationTabProps {
  state: AppState;
  selectedClientId: string;
  competencia?: string;
  actorName?: string;
  actorRole?: string;
  isMaster: boolean;
  onNavigateTab?: (tab: PessoalSubView) => void;
  onOpenUsersGovernance?: () => void;
}

export function DpAuditAndLegislationTab({
  state,
  selectedClientId,
  competencia = todayIso().slice(0, 7),
  actorName = 'Equipe APEX',
  actorRole = 'auditor_master',
  isMaster,
  onNavigateTab,
  onOpenUsersGovernance,
}: DpAuditAndLegislationTabProps) {
  const [query, setQuery] = useState('');
  const [sevFilter, setSevFilter] = useState<'todos' | 'alta' | 'media' | 'baixa'>('todos');
  const [selectedVigenciaId, setSelectedVigenciaId] = useState<string>(
    () => resolveDpRulesForCompetencia(competencia).id,
  );

  // Parecer Assistido por IA (opcional — requer GEMINI_API_KEY no servidor)
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResponse, setAiResponse] = useState<{
    ok: boolean;
    parecer?: string;
    model?: string;
    error?: string;
  } | null>(null);

  const selectedVigencia = useMemo(
    () =>
      DP_LEGISLATION_VIGENCIAS.find((v) => v.id === selectedVigenciaId) ||
      DP_LEGISLATION_VIGENCIAS[0],
    [selectedVigenciaId],
  );

  const findings = useMemo(
    () => runDpComplianceAudit(state, selectedClientId || undefined, competencia),
    [state, selectedClientId, competencia],
  );

  const filteredFindings = useMemo(
    () =>
      sevFilter === 'todos'
        ? findings
        : findings.filter((f) => f.severidade === sevFilter),
    [findings, sevFilter],
  );

  const highCount = findings.filter((f) => f.severidade === 'alta').length;
  const medCount = findings.filter((f) => f.severidade === 'media').length;

  const logs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (state.hrAuditLogs || [])
      .filter((item) => {
        if (selectedClientId && item.cli !== selectedClientId) return false;
        if (!q) return true;
        return (
          item.operacao.toLowerCase().includes(q) ||
          item.empresaNome.toLowerCase().includes(q) ||
          item.usuario.toLowerCase().includes(q) ||
          (item.alvo || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [state.hrAuditLogs, selectedClientId, query]);

  const authorizedDpStaff = useMemo(() => {
    return (state.team || []).filter((member) => {
      if (!member.ativo) return false;
      const perms = resolveStaffPermissions(member.papel, member.permissions);
      const mods = resolveUserAllowedModules(member, member.papel, perms);
      return mods.includes('pessoal');
    });
  }, [state.team]);

  const handleRequestAiOpinion = async () => {
    setAiLoading(true);
    setAiResponse(null);
    try {
      const targetClient = selectedClientId
        ? state.c.find((c) => c.id === selectedClientId)
        : undefined;
      const res = await fetch('/api/pessoal/ai-audit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
          'X-Apex-Role': actorRole,
          'X-Apex-Actor': actorName,
        },
        body: JSON.stringify({
          empresaNome: targetClient?.nome || 'Carteira Consolidada APEX',
          competencia,
          pergunta: aiQuestion.trim() || undefined,
          achados: findings.slice(0, 20).map((f) => ({
            severidade: f.severidade,
            categoria: f.categoria,
            empresaNome: f.empresaNome,
            titulo: f.titulo,
            diagnostico: f.diagnostico,
            baseLegal: f.baseLegal,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setAiResponse({
          ok: false,
          error:
            json.error ||
            'Serviço de parecer assistido por IA indisponível no momento. Os alertas determinísticos acima permanecem 100% operacionais.',
        });
      } else {
        setAiResponse({
          ok: true,
          parecer: json.parecer,
          model: json.model,
        });
      }
    } catch {
      setAiResponse({
        ok: false,
        error:
          'Não foi possível contatar o servidor para parecer assistido. Use o Auditor Preventivo acima normalmente.',
      });
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="dp-audit-panel">
      <SectionGuideBanner
        title="Auditoria Preventiva, Motor de Regras 2026 e Governança LGPD"
        description="Conferência automática de riscos trabalhistas (Salário-Família, férias em dobro, pisos salariais, folha, SST e eSocial), tabelas oficiais por vigência (2024–2026) e trilha completa de auditoria."
        tip="Clique em 'Ir corrigir' em qualquer alerta abaixo para abrir diretamente a aba onde o ajuste deve ser feito."
      />

      {/* 1. Auditor Trabalhista Inteligente Preventivo */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <ShieldAlert className="h-4 w-4 text-teal-600" />
              <span>
                Auditor Trabalhista Preventivo — Comp. {monthLabel(competencia)} ({findings.length}{' '}
                achado{findings.length === 1 ? '' : 's'})
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {findings.length === 0
                ? 'Nenhuma inconsistência trabalhista ou previdenciária detectada no escopo atual.'
                : `${highCount} risco(s) alto(s) · ${medCount} atenção média · validação determinística baseada na CLT, eSocial S-1.3 e tabelas ${selectedVigencia.vigenciaInicio.slice(0, 4)}.`}
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
            {(
              [
                ['todos', `Todos (${findings.length})`],
                ['alta', `Alta (${highCount})`],
                ['media', `Média (${medCount})`],
                ['baixa', `Baixa (${findings.length - highCount - medCount})`],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setSevFilter(val)}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
                  sevFilter === val
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-96 overflow-y-auto">
          {filteredFindings.length === 0 ? (
            <div className="p-6 text-center text-xs text-emerald-700 dark:text-emerald-400 flex items-center justify-center gap-2">
              <CheckCircle2 className="h-4 w-4" />
              <span>Nenhum alerta nesta severidade. Conformidade verificada!</span>
            </div>
          ) : (
            filteredFindings.map((item) => (
              <div
                key={item.id}
                className="px-4 py-3 flex flex-wrap items-start justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-bold uppercase text-[10px] tracking-wide ${
                        item.severidade === 'alta'
                          ? 'text-rose-600 dark:text-rose-400'
                          : item.severidade === 'media'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-sky-600 dark:text-sky-400'
                      }`}
                    >
                      {item.severidade === 'alta'
                        ? 'Risco Alto'
                        : item.severidade === 'media'
                          ? 'Atenção'
                          : 'Informativo'}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-semibold text-slate-500">{item.categoria}</span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {item.empresaNome}
                    </span>
                  </div>
                  <div className="font-bold text-slate-900 dark:text-white">{item.titulo}</div>
                  <div className="text-slate-600 dark:text-slate-300">{item.diagnostico}</div>
                  <div className="text-[11px] text-slate-500">
                    <strong>Base legal:</strong> {item.baseLegal} · <strong>Como resolver:</strong>{' '}
                    {item.sugestao}
                  </div>
                </div>
                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab(item.targetTab)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Ir corrigir <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        {/* Optional Gemini AI Advisory Panel (server-side proxy, strictly read-only) */}
        <div className="px-4 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[240px]">
              <FieldWithHint
                label="Parecer Consultivo Assistido (Opcional — somente leitura)"
                hint="Pergunte uma dúvida técnica sobre os achados acima; nunca altera cálculos nem transmite dados."
              >
                <input
                  type="text"
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  placeholder="Ex: Qual ordem de prioridade devo seguir antes do fechamento da folha?"
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </FieldWithHint>
            </div>
            <button
              type="button"
              disabled={aiLoading}
              onClick={handleRequestAiOpinion}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-teal-700 hover:bg-slate-800 dark:hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{aiLoading ? 'Gerando parecer...' : 'Gerar Parecer Técnico'}</span>
            </button>
          </div>
          {aiResponse && (
            <div
              className={`rounded-lg border p-3 text-xs whitespace-pre-wrap ${
                aiResponse.ok
                  ? 'border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                  : 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
              }`}
            >
              {aiResponse.ok ? (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-teal-700 dark:text-teal-400">
                    Parecer Consultivo (Apoio à equipe APEX · não substitui conferência contábil)
                  </div>
                  <div>{aiResponse.parecer}</div>
                </div>
              ) : (
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{aiResponse.error}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 2. Motor Central de Regras por Vigência (2024–2026) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <BookOpen className="h-4 w-4 text-teal-600" />
            <span>Motor Central de Regras Trabalhistas e Previdenciárias por Vigência</span>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="dp-vigencia-select" className="text-[11px] font-semibold text-slate-500">
              Vigência consultada:
            </label>
            <select
              id="dp-vigencia-select"
              value={selectedVigencia.id}
              onChange={(e) => setSelectedVigenciaId(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              {DP_LEGISLATION_VIGENCIAS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Summary strip for selected vigencia */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <div className="text-[11px] text-slate-500">Salário Mínimo</div>
            <div className="text-base font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
              {brl(selectedVigencia.salarioMinimo)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <div className="text-[11px] text-slate-500">Teto INSS</div>
            <div className="text-base font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
              {brl(selectedVigencia.tetoInss)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <div className="text-[11px] text-slate-500">Salário-Família (Cota)</div>
            <div className="text-base font-extrabold font-mono tabular-nums text-teal-700 dark:text-teal-400">
              {brl(selectedVigencia.salarioFamiliaCota)}
            </div>
            <div className="text-[10px] text-slate-500 font-mono">
              Limite: {brl(selectedVigencia.salarioFamiliaLimite)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
            <div className="text-[11px] text-slate-500">IRRF — Isenção Efetiva</div>
            <div className="text-base font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
              {selectedVigencia.irrfReducaoAdicional
                ? brl(selectedVigencia.irrfReducaoAdicional.limiteIsencaoTotal)
                : brl(selectedVigencia.faixasIrrf[0]?.limit || 0)}
            </div>
            <div className="text-[10px] text-slate-500">
              {selectedVigencia.irrfReducaoAdicional
                ? `Redução gradual até ${brl(selectedVigencia.irrfReducaoAdicional.limiteReducaoGradual)}`
                : `Desc. simplificado ${brl(selectedVigencia.irrfDescontoSimplificado)}`}
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          <strong>Base normativa:</strong> {selectedVigencia.referenciaNormativa} ·{' '}
          <strong>Fonte:</strong> {selectedVigencia.fonteOficial}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          <div className="space-y-1.5">
            <div className="font-bold text-slate-800 dark:text-slate-200">
              Tabela Progressiva INSS ({selectedVigencia.vigenciaInicio.slice(0, 4)})
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {selectedVigencia.faixasInss.map((row, idx) => {
                const prevLimit = idx === 0 ? 0 : selectedVigencia.faixasInss[idx - 1].limit + 0.01;
                return (
                  <div
                    key={idx}
                    className="px-3 py-1.5 flex justify-between font-mono tabular-nums"
                  >
                    <span className="font-sans text-slate-600 dark:text-slate-300">
                      {idx === 0
                        ? `Até ${brl(row.limit)}`
                        : `${brl(prevLimit)} a ${brl(row.limit)}`}
                    </span>
                    <span className="font-bold">{(row.rate * 100).toFixed(1).replace('.', ',')}%</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-bold text-slate-800 dark:text-slate-200">
              Tabela IRRF (Desc. Simplificado {brl(selectedVigencia.irrfDescontoSimplificado)})
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {selectedVigencia.faixasIrrf.map((row, idx) => {
                const prevLimit = idx === 0 ? 0 : selectedVigencia.faixasIrrf[idx - 1].limit + 0.01;
                return (
                  <div
                    key={idx}
                    className="px-3 py-1.5 flex justify-between font-mono tabular-nums"
                  >
                    <span className="font-sans text-slate-600 dark:text-slate-300">
                      {row.limit === Infinity
                        ? `Acima de ${brl(selectedVigencia.faixasIrrf[idx - 1].limit)}`
                        : idx === 0
                          ? `Até ${brl(row.limit)}`
                          : `${brl(prevLimit)} a ${brl(row.limit)}`}
                    </span>
                    <span>
                      <strong>{(row.rate * 100).toFixed(1).replace('.', ',')}%</strong> ·{' '}
                      {brl(row.deduction)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-bold text-slate-800 dark:text-slate-200">
              Calendário Legal Padrão de Obrigações
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {DP_LEGISLATION_TABLES_REFERENCE.prazosMensais.map((row) => (
                <div key={row.obrigacao} className="px-3 py-1.5">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    {row.obrigacao}
                  </div>
                  <div className="text-[11px] text-slate-500">{row.prazo}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Histórico de Atualizações das Regras Legais */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
            <History className="h-3.5 w-3.5 text-teal-600" />
            <span>Histórico de Atualizações de Tabelas e Vigências</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
            {DP_RULES_CHANGE_HISTORY.map((entry) => (
              <div key={entry.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-[11px] text-slate-500 mr-2">
                    {formatDate(entry.data)}
                  </span>
                  <strong className="text-slate-900 dark:text-white">{entry.parametro}</strong>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    {entry.valorNovo}
                  </div>
                </div>
                <span className="text-[11px] text-slate-500">{entry.norma}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Access Governance & LGPD Isolation Banner */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Lock className="h-4 w-4 text-teal-600" />
              <span>Segurança, Isolamento Multiempresas e Governança de Acesso (LGPD)</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 max-w-3xl">
              Este módulo PESSOAL é exclusivamente interno do escritório APEX Inteligência Empresarial Ltda. Usuários de empresas clientes e a Área do Cliente não possuem acesso aos cadastros internos de funcionários, folhas de pagamento, cálculos trabalhistas, SST, encargos, auditoria ou transmissões do eSocial.
            </p>
          </div>
          {isMaster && onOpenUsersGovernance && (
            <button
              type="button"
              onClick={onOpenUsersGovernance}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-teal-800 whitespace-nowrap cursor-pointer"
            >
              <Users className="h-3.5 w-3.5" /> Gerenciar Permissões (Auditor Master)
            </button>
          )}
        </div>

        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
          <span className="font-semibold text-slate-800 dark:text-slate-100">
            Equipe APEX autorizada no módulo Pessoal ({authorizedDpStaff.length}):
          </span>
          {authorizedDpStaff.map((member) => (
            <span key={member.id}>
              {member.nome} ({ROLE_SHORT_LABELS[member.papel]})
            </span>
          ))}
        </div>
      </section>

      {/* 4. DP Audit Trail */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
            <ShieldCheck className="h-4 w-4 text-teal-600" />
            <span>Trilha de Auditoria do Departamento Pessoal ({logs.length})</span>
          </div>
          <label className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar auditoria DP..."
              aria-label="Filtrar auditoria DP"
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 w-56"
            />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500">
                <th className="py-2 px-4">Data / Hora</th>
                <th className="py-2 px-3">Empresa</th>
                <th className="py-2 px-3">Usuário</th>
                <th className="py-2 px-3">Operação</th>
                <th className="py-2 px-4">Alvo / Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-7 px-4 text-center text-slate-500">
                    Todas as consultas de CPF, admissões, cálculos de folha, reaberturas, férias, rescisões e validações do eSocial são registradas aqui automaticamente.
                  </td>
                </tr>
              ) : (
                logs.slice(0, 80).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 px-4 font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                      {formatDate(log.dataIso)}{' '}
                      {new Date(log.timestamp).toLocaleTimeString('pt-BR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2 px-3 font-medium">{log.empresaNome}</td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{log.usuario}</td>
                    <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">
                      {log.operacao}
                    </td>
                    <td className="py-2 px-4 text-slate-600 dark:text-slate-300">
                      {log.alvo}
                      {log.detalhes ? ` · ${log.detalhes}` : ''}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
