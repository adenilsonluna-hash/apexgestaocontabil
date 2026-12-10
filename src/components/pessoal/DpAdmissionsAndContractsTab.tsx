import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileSignature,
  Plus,
  Scale,
  Trash2,
} from 'lucide-react';
import { AppState, Client, HrEmployee, HrUnionConvention } from '../../types/apex';
import { addDaysIso, diffDaysIso } from '../../utils/dpCalculations';
import { brl, formatDate, todayIso, uid } from '../../utils/format';
import { HR_CONTRACT_LABELS } from '../../utils/hr';
import { FieldWithHint, SectionGuideBanner } from './DpFieldHelp';

interface DpAdmissionsAndContractsTabProps {
  state: AppState;
  selectedClient?: Client;
  actorName: string;
  onUpdateState: (updater: (prev: AppState) => AppState) => void;
  onLogAudit: (
    acao: string,
    modulo: 'admissao' | 'cadastro' | 'configuracao',
    detalhes: string,
    cliId?: string,
  ) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
  onNavigateTab: (tab: 'funcionarios' | 'documentos') => void;
}

const CHECKLIST_ITEMS = [
  { key: 'cpfRgOk', label: 'CPF e RG conferidos', hint: 'Documento pessoal com foto legível' },
  { key: 'ctpsPisOk', label: 'CTPS Digital / PIS validado', hint: 'Qualificação cadastral sem divergência' },
  { key: 'asoAdmissionalOk', label: 'ASO Admissional Apto', hint: 'Emitido por médico do trabalho antes do início' },
  { key: 'contratoAssinadoOk', label: 'Contrato de Trabalho assinado', hint: 'Experiência, indeterminado, aprendiz ou estágio' },
  { key: 'dependentesDocsOk', label: 'Certidões de Dependentes', hint: 'Necessário para IRRF e Salário-Família' },
  { key: 'esocialS2200Ok', label: 'S-2190 / S-2200 enviado', hint: 'Obrigatório até o dia anterior ao início' },
] as const;

export const DpAdmissionsAndContractsTab: React.FC<DpAdmissionsAndContractsTabProps> = ({
  state,
  selectedClient,
  actorName,
  onUpdateState,
  onLogAudit,
  onNotify,
  onNavigateTab,
}) => {
  const [subTab, setSubTab] = useState<'contratos' | 'cct'>('contratos');
  const [selectedEmpId, setSelectedEmpId] = useState('');

  // CCT Form State
  const [sindicatoNome, setSindicatoNome] = useState('');
  const [sindicatoCnpj, setSindicatoCnpj] = useState('');
  const [categoriaProfissional, setCategoriaProfissional] = useState('');
  const [dataBaseMes, setDataBaseMes] = useState('05');
  const [vigenciaInicio, setVigenciaInicio] = useState(`${todayIso().slice(0, 4)}-01-01`);
  const [vigenciaFim, setVigenciaFim] = useState(`${todayIso().slice(0, 4)}-12-31`);
  const [pisoSalarial, setPisoSalarial] = useState('1750');
  const [reajustePercent, setReajustePercent] = useState('5.5');
  const [he50Pct, setHe50Pct] = useState('50');
  const [he100Pct, setHe100Pct] = useState('100');
  const [noturnoPct, setNoturnoPct] = useState('20');
  const [beneficiosObrigatorios, setBeneficiosObrigatorios] = useState('');

  const today = todayIso();

  const companyEmployees = useMemo(() => {
    if (!selectedClient) return [];
    return (state.hrEmployees || [])
      .filter((e) => e.cli === selectedClient.id && e.status !== 'desligado')
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [state.hrEmployees, selectedClient]);

  const companyCcts = useMemo(() => {
    if (!selectedClient) return [];
    return (state.hrUnionsCct || []).filter((u) => u.cli === selectedClient.id);
  }, [state.hrUnionsCct, selectedClient]);

  const activeEmp: HrEmployee | undefined =
    companyEmployees.find((e) => e.id === selectedEmpId) || companyEmployees[0];

  const experienceAlerts = useMemo(() => {
    return companyEmployees
      .map((emp) => {
        const exp1 = emp.dataFimExperiencia1 || (emp.tipoContrato === 'experiencia' ? addDaysIso(emp.dataAdmissao, 44) : '');
        const exp2 = emp.dataFimExperiencia2 || '';
        const target = exp2 || exp1;
        if (!target) return null;
        const daysLeft = diffDaysIso(today, target);
        return { emp, exp1, exp2, target, daysLeft };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [companyEmployees, today]);

  if (!selectedClient) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <Building2 className="mx-auto mb-2 h-8 w-8 text-slate-400" />
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Selecione uma empresa cliente acima para gerenciar Admissões, Contratos e Convenções Coletivas.
        </p>
      </div>
    );
  }

  const toggleChecklistItem = (emp: HrEmployee, key: (typeof CHECKLIST_ITEMS)[number]['key']) => {
    onUpdateState((prev) => ({
      ...prev,
      hrEmployees: (prev.hrEmployees || []).map((e) =>
        e.id === emp.id
          ? {
              ...e,
              checklistAdmissional: {
                ...(e.checklistAdmissional || {}),
                [key]: !e.checklistAdmissional?.[key],
              },
              atualizadoEm: today,
            }
          : e,
      ),
    }));
  };

  const handleSetExperienceDates = (emp: HrEmployee, dias1: number, dias2: number) => {
    const d1 = addDaysIso(emp.dataAdmissao, Math.max(1, dias1) - 1);
    const d2 = dias2 > 0 ? addDaysIso(d1, dias2) : undefined;
    onUpdateState((prev) => ({
      ...prev,
      hrEmployees: (prev.hrEmployees || []).map((e) =>
        e.id === emp.id
          ? {
              ...e,
              tipoContrato: 'experiencia',
              dataFimExperiencia1: d1,
              dataFimExperiencia2: d2,
              atualizadoEm: today,
            }
          : e,
      ),
    }));
    onLogAudit(
      `Contrato de experiência configurado (${dias1}+${dias2}d) para ${emp.nome}`,
      'admissao',
      `1º período até ${formatDate(d1)}${d2 ? ` · 2º período até ${formatDate(d2)}` : ''}.`,
      selectedClient.id,
    );
    onNotify(`Prazos de experiência atualizados para ${emp.nome}.`, 'success');
  };

  const handleEffectivateClt = (emp: HrEmployee) => {
    onUpdateState((prev) => ({
      ...prev,
      hrEmployees: (prev.hrEmployees || []).map((e) =>
        e.id === emp.id
          ? {
              ...e,
              tipoContrato: 'clt',
              status: 'ativo',
              atualizadoEm: today,
            }
          : e,
      ),
    }));
    onLogAudit(
      `Contrato efetivado para CLT Indeterminado — ${emp.nome}`,
      'cadastro',
      'Efetivação após período de experiência ou conclusão admissional.',
      selectedClient.id,
    );
    onNotify(`${emp.nome} efetivado(a) em contrato CLT por prazo indeterminado.`, 'success');
  };

  const handleCreateCct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sindicatoNome.trim()) {
      onNotify('Informe o nome do sindicato da categoria.', 'warning');
      return;
    }
    const cct: HrUnionConvention = {
      id: uid(),
      cli: selectedClient.id,
      sindicatoNome: sindicatoNome.trim(),
      sindicatoCnpj: sindicatoCnpj.trim() || undefined,
      categoriaProfissional: categoriaProfissional.trim() || 'Geral / Comércio e Serviços',
      dataBaseMes,
      vigenciaInicio,
      vigenciaFim,
      pisoSalarial: Number(pisoSalarial.replace(',', '.')) || 0,
      reajustePercent: Number(reajustePercent.replace(',', '.')) || 0,
      adicionalHoraExtra50Percent: Math.max(50, Number(he50Pct) || 50),
      adicionalHoraExtra100Percent: Math.max(100, Number(he100Pct) || 100),
      adicionalNoturnoPercent: Math.max(20, Number(noturnoPct) || 20),
      beneficiosObrigatorios: beneficiosObrigatorios.trim() || undefined,
      conferidoPelaEquipe: false,
      ativa: true,
      criadoEm: today,
    };
    onUpdateState((prev) => ({
      ...prev,
      hrUnionsCct: [cct, ...(prev.hrUnionsCct || [])],
    }));
    onLogAudit(
      `Convenção Coletiva cadastrada: ${cct.sindicatoNome}`,
      'configuracao',
      `Piso ${brl(cct.pisoSalarial)} · HE ${cct.adicionalHoraExtra50Percent}%/${cct.adicionalHoraExtra100Percent}% · Aguardando conferência da equipe.`,
      selectedClient.id,
    );
    setSindicatoNome('');
    setSindicatoCnpj('');
    setCategoriaProfissional('');
    setBeneficiosObrigatorios('');
    onNotify('CCT cadastrada! Confira as regras e clique em "Conferir e Ativar" para aplicar na folha.', 'success');
  };

  const handleConfirmCct = (cct: HrUnionConvention) => {
    onUpdateState((prev) => ({
      ...prev,
      hrUnionsCct: (prev.hrUnionsCct || []).map((u) =>
        u.id === cct.id
          ? {
              ...u,
              conferidoPelaEquipe: !u.conferidoPelaEquipe,
              conferidoPor: !u.conferidoPelaEquipe ? actorName : undefined,
              conferidoEm: !u.conferidoPelaEquipe ? today : undefined,
            }
          : u,
      ),
    }));
    onLogAudit(
      `${cct.conferidoPelaEquipe ? 'Revogada' : 'Confirmada'} conferência técnica da CCT ${cct.sindicatoNome}`,
      'configuracao',
      `Piso ${brl(cct.pisoSalarial)}`,
      selectedClient.id,
    );
    onNotify(
      cct.conferidoPelaEquipe
        ? 'Conferência da CCT removida.'
        : 'CCT conferida e ativa automaticamente na conferência da folha de pagamento!',
      'success',
    );
  };

  const handleDeleteCct = (id: string) => {
    onUpdateState((prev) => ({
      ...prev,
      hrUnionsCct: (prev.hrUnionsCct || []).filter((u) => u.id !== id),
    }));
    onNotify('Convenção Coletiva removida.', 'info');
  };

  return (
    <div className="space-y-4">
      <SectionGuideBanner
        title={`Admissões, Contratos e Convenções Coletivas — ${selectedClient.nome}`}
        description="Acompanhe o checklist admissional, controle prazos de experiência (45/90 dias) e cadastre a Convenção Coletiva (CCT) para validar pisos e adicionais automaticamente."
        tip="Toda CCT só entra na folha após a marcação 'Conferido pela equipe', evitando aplicação incorreta."
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setSubTab('contratos')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              subTab === 'contratos'
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            Checklist Admissional & Contratos ({companyEmployees.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('cct')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              subTab === 'cct'
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Scale className="h-3.5 w-3.5" />
            Sindicatos e Convenções Coletivas ({companyCcts.length})
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab('funcionarios')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova Admissão
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('documentos')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
          >
            <FileSignature className="h-3.5 w-3.5" />
            Gerar Contratos PDF/Word
          </button>
        </div>
      </div>

      {subTab === 'contratos' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Checklist Admissional por Funcionário */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Checklist Admissional e Gestão do Contrato
              </h4>
              <select
                value={activeEmp?.id || ''}
                onChange={(e) => setSelectedEmpId(e.target.value)}
                aria-label="Selecionar colaborador para checklist"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {companyEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.nome} — {HR_CONTRACT_LABELS[emp.tipoContrato]}
                  </option>
                ))}
              </select>
            </div>

            {!activeEmp ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Nenhum colaborador ativo nesta empresa. Cadastre uma admissão em "Empresas e Funcionários".
              </p>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40 sm:grid-cols-4">
                  <div>
                    <span className="text-[10px] text-slate-500">Contrato Atual</span>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {HR_CONTRACT_LABELS[activeEmp.tipoContrato]}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500">Admissão</span>
                    <p className="font-mono font-semibold text-slate-900 dark:text-white">
                      {formatDate(activeEmp.dataAdmissao)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500">Salário Base</span>
                    <p className="font-mono font-semibold text-slate-900 dark:text-white">
                      {brl(activeEmp.salario)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500">Progresso Checklist</span>
                    <p className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {CHECKLIST_ITEMS.filter((i) => activeEmp.checklistAdmissional?.[i.key]).length}/
                      {CHECKLIST_ITEMS.length} itens
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {CHECKLIST_ITEMS.map((item) => {
                    const checked = Boolean(activeEmp.checklistAdmissional?.[item.key]);
                    return (
                      <label
                        key={item.key}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-xs transition ${
                          checked
                            ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleChecklistItem(activeEmp, item.key)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600"
                        />
                        <div>
                          <div className="font-semibold text-slate-800 dark:text-slate-100">
                            {item.label}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {item.hint}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => handleSetExperienceDates(activeEmp, 45, 45)}
                    className="whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    Definir Experiência 45 + 45 dias
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetExperienceDates(activeEmp, 30, 60)}
                    className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Definir 30 + 60 dias
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEffectivateClt(activeEmp)}
                    className="whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Efetivar CLT Indeterminado
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: Alertas de Contratos de Experiência e Prazos */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
            <h4 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              <Clock className="h-4 w-4 text-amber-600" />
              Vencimentos de Experiência (Art. 445 CLT)
            </h4>
            {experienceAlerts.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-700">
                Nenhum contrato em período de experiência configurado nesta empresa.
              </p>
            ) : (
              <div className="space-y-2">
                {experienceAlerts.map(({ emp, exp1, exp2, target, daysLeft }) => (
                  <div
                    key={emp.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900 dark:text-white">
                        {emp.nome}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        1º período: {formatDate(exp1)}
                        {exp2 ? ` · 2º período: ${formatDate(exp2)}` : ''}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-[11px] font-bold ${
                        daysLeft < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : daysLeft <= 10
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {daysLeft < 0
                        ? `Vencido (${formatDate(target)})`
                        : `${daysLeft}d (${formatDate(target)})`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Form Nova CCT */}
          <form
            onSubmit={handleCreateCct}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5"
          >
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
              Cadastrar Sindicato / Convenção Coletiva (CCT)
            </h4>
            <FieldWithHint
              label="Nome do Sindicato"
              hint="Ex.: Sindicato dos Comerciários do Estado — identifica a convenção da empresa."
              required
            >
              <input
                type="text"
                value={sindicatoNome}
                onChange={(e) => setSindicatoNome(e.target.value)}
                placeholder="Ex.: SINDCOMÉRCIO"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </FieldWithHint>
            <div className="grid grid-cols-2 gap-3">
              <FieldWithHint
                label="CNPJ do Sindicato"
                hint="Opcional — usado nas guias e S-2200."
              >
                <input
                  type="text"
                  value={sindicatoCnpj}
                  onChange={(e) => setSindicatoCnpj(e.target.value)}
                  placeholder="00.000.000/0001-00"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
              <FieldWithHint
                label="Mês Data-Base"
                hint="Mês anual de reajuste da categoria."
              >
                <select
                  value={dataBaseMes}
                  onChange={(e) => setDataBaseMes(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {['01','02','03','04','05','06','07','08','09','10','11','12'].map((m) => (
                    <option key={m} value={m}>Mês {m}</option>
                  ))}
                </select>
              </FieldWithHint>
            </div>
            <FieldWithHint
              label="Categoria Profissional"
              hint="Ex.: Comércio Varejista, Serviços Contábeis, Indústria."
            >
              <input
                type="text"
                value={categoriaProfissional}
                onChange={(e) => setCategoriaProfissional(e.target.value)}
                placeholder="Ex.: Comércio Varejista"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </FieldWithHint>
            <div className="grid grid-cols-2 gap-3">
              <FieldWithHint label="Início Vigência" hint="Data inicial da CCT homologada.">
                <input
                  type="date"
                  value={vigenciaInicio}
                  onChange={(e) => setVigenciaInicio(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
              <FieldWithHint label="Fim Vigência" hint="O sistema alerta 60 dias antes do vencimento.">
                <input
                  type="date"
                  value={vigenciaFim}
                  onChange={(e) => setVigenciaFim(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FieldWithHint
                label="Piso Salarial (R$)"
                hint="A folha alerta se algum CLT ganhar abaixo deste piso."
              >
                <input
                  type="number"
                  step="0.01"
                  value={pisoSalarial}
                  onChange={(e) => setPisoSalarial(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
              <FieldWithHint label="Reajuste (%)" hint="Percentual de dissídio da última CCT.">
                <input
                  type="number"
                  step="0.01"
                  value={reajustePercent}
                  onChange={(e) => setReajustePercent(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <FieldWithHint label="HE Normal (%)" hint="Mínimo CLT: 50%.">
                <input
                  type="number"
                  value={he50Pct}
                  onChange={(e) => setHe50Pct(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
              <FieldWithHint label="HE Dom/Fer (%)" hint="Mínimo CLT: 100%.">
                <input
                  type="number"
                  value={he100Pct}
                  onChange={(e) => setHe100Pct(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
              <FieldWithHint label="Noturno (%)" hint="Mínimo CLT: 20%.">
                <input
                  type="number"
                  value={noturnoPct}
                  onChange={(e) => setNoturnoPct(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
            </div>
            <FieldWithHint
              label="Benefícios / Cláusulas Obrigatórias"
              hint="Ex.: Cesta básica R$ 250, Quebra de caixa 10%, Auxílio-creche."
            >
              <input
                type="text"
                value={beneficiosObrigatorios}
                onChange={(e) => setBeneficiosObrigatorios(e.target.value)}
                placeholder="Resumo das cláusulas sociais"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </FieldWithHint>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Salvar Convenção Coletiva
            </button>
          </form>

          {/* Listagem CCTs */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
              Convenções Cadastradas para {selectedClient.nome}
            </h4>
            {companyCcts.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
                Nenhuma Convenção Coletiva cadastrada. Cadastre ao lado para validar pisos salariais e percentuais de hora extra automaticamente na folha.
              </p>
            ) : (
              companyCcts.map((cct) => (
                <div
                  key={cct.id}
                  className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-700"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {cct.sindicatoNome}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {cct.categoriaProfissional} · Data-base mês {cct.dataBaseMes} · Vigência{' '}
                        {formatDate(cct.vigenciaInicio)} a {formatDate(cct.vigenciaFim)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleConfirmCct(cct)}
                        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          cct.conferidoPelaEquipe
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                        }`}
                      >
                        {cct.conferidoPelaEquipe ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Conferida e Ativa
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Conferir e Ativar na Folha
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={`Remover CCT ${cct.sindicatoNome}`}
                        onClick={() => handleDeleteCct(cct.id)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:text-rose-600 dark:border-slate-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800 sm:grid-cols-4">
                    <div>
                      <span className="text-[10px] text-slate-500">Piso Salarial</span>
                      <p className="font-mono font-bold text-slate-900 dark:text-white">
                        {brl(cct.pisoSalarial)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500">HE Normal / Dom</span>
                      <p className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {cct.adicionalHoraExtra50Percent}% / {cct.adicionalHoraExtra100Percent}%
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500">Adic. Noturno</span>
                      <p className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {cct.adicionalNoturnoPercent}%
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500">Reajuste</span>
                      <p className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {cct.reajustePercent}%
                      </p>
                    </div>
                  </div>
                  {cct.beneficiosObrigatorios && (
                    <p className="mt-2 text-[11px] text-slate-600 dark:text-slate-400">
                      Cláusulas sociais: {cct.beneficiosObrigatorios}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
