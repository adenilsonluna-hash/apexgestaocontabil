import React, { useMemo, useState } from 'react';
import {
  Building2,
  HeartPulse,
  Lock,
  Plus,
  ShieldAlert,
  Trash2,
  Wallet,
} from 'lucide-react';
import { AppState, Client, HrSstRecord, HrSstRecordType } from '../../types/apex';
import { brl, formatDate, todayIso, uid } from '../../utils/format';
import { FieldWithHint, SectionGuideBanner } from './DpFieldHelp';

interface DpSstAndBenefitsTabProps {
  state: AppState;
  selectedClient?: Client;
  actorName: string;
  isAuditorMaster: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState) => void;
  onLogAudit: (
    acao: string,
    modulo: 'cadastro' | 'configuracao' | 'afastamento',
    detalhes: string,
    cliId?: string,
  ) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const SST_TYPE_LABELS: Record<HrSstRecordType, string> = {
  aso: 'ASO — Exame Ocupacional (S-2220)',
  aso_admissional: 'ASO Admissional (S-2220)',
  aso_periodico: 'ASO Periódico (S-2220)',
  aso_retorno: 'ASO Retorno ao Trabalho (S-2220)',
  aso_mudanca_risco: 'ASO Mudança de Risco (S-2220)',
  aso_demissional: 'ASO Demissional (S-2220)',
  pgr: 'PGR — Programa de Gerenciamento de Riscos',
  pcmso: 'PCMSO — Controle Médico de Saúde Ocupacional',
  ltcat: 'LTCAT — Laudo Técnico Ambiental',
  cat: 'CAT — Comunicação de Acidente de Trabalho (S-2210)',
  ppp: 'PPP — Perfil Profissiográfico Previdenciário (S-2240)',
  treinamento_nr: 'Treinamento Obrigatório de NR',
  epi: 'Entrega / Controle de EPI (NR-6)',
};

export const DpSstAndBenefitsTab: React.FC<DpSstAndBenefitsTabProps> = ({
  state,
  selectedClient,
  actorName,
  isAuditorMaster,
  onUpdateState,
  onLogAudit,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'sst' | 'beneficios'>('sst');

  // SST form
  const [sstTipo, setSstTipo] = useState<HrSstRecordType>('aso');
  const [sstEmpId, setSstEmpId] = useState('');
  const [sstTitulo, setSstTitulo] = useState('');
  const [sstDataEmissao, setSstDataEmissao] = useState(todayIso());
  const [sstDataValidade, setSstDataValidade] = useState('');
  const [sstClinica, setSstClinica] = useState('');
  const [sstCrm, setSstCrm] = useState('');
  const [sstResultado, setSstResultado] = useState<'apto' | 'inapto' | 'apto_com_restricoes' | 'vigente'>('apto');
  const [sstObs, setSstObs] = useState('');

  // Benefits editor
  const [benEmpId, setBenEmpId] = useState('');

  const today = todayIso();

  const companyEmployees = useMemo(() => {
    if (!selectedClient) return [];
    return (state.hrEmployees || [])
      .filter((e) => e.cli === selectedClient.id && e.status !== 'desligado')
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [state.hrEmployees, selectedClient]);

  const companySst = useMemo(() => {
    if (!selectedClient) return [];
    return (state.hrSstRecords || [])
      .filter((s) => s.cli === selectedClient.id)
      .sort((a, b) => (a.dataValidade || '9999').localeCompare(b.dataValidade || '9999'));
  }, [state.hrSstRecords, selectedClient]);

  const selectedBenEmp =
    companyEmployees.find((e) => e.id === benEmpId) || companyEmployees[0];

  if (!selectedClient) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <Building2 className="mx-auto mb-2 h-8 w-8 text-slate-400" />
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Selecione uma empresa cliente acima para controlar SST, Exames Ocupacionais e Benefícios.
        </p>
      </div>
    );
  }

  const handleSaveSst = (e: React.FormEvent) => {
    e.preventDefault();
    const emp = companyEmployees.find((x) => x.id === sstEmpId);
    if ((sstTipo === 'aso' || sstTipo === 'cat' || sstTipo === 'epi') && !emp) {
      onNotify('Selecione o colaborador vinculado a este registro de SST.', 'warning');
      return;
    }
    const eventoMap: Partial<Record<HrSstRecordType, 'S-2210' | 'S-2220' | 'S-2240'>> = {
      cat: 'S-2210',
      aso: 'S-2220',
      ppp: 'S-2240',
      ltcat: 'S-2240',
    };
    const rec: HrSstRecord = {
      id: uid(),
      cli: selectedClient.id,
      employeeId: emp?.id,
      funcionarioNome: emp?.nome,
      tipo: sstTipo,
      titulo: sstTitulo.trim() || SST_TYPE_LABELS[sstTipo],
      dataEmissao: sstDataEmissao,
      dataValidade: sstDataValidade || undefined,
      clinicaOuResponsavel: sstClinica.trim() || undefined,
      crmOuRegistro: sstCrm.trim() || undefined,
      resultadoAso: sstTipo === 'aso' ? (sstResultado === 'vigente' ? 'apto' : sstResultado) : undefined,
      status: sstDataValidade && sstDataValidade < today ? 'vencido' : 'vigente',
      eventoEsocial: eventoMap[sstTipo],
      dadoSensivelLgpd: sstTipo === 'aso' || sstTipo === 'cat',
      observacoes: sstObs.trim() || undefined,
      criadoEm: today,
      criadoPor: actorName,
    };

    onUpdateState((prev) => ({
      ...prev,
      hrSstRecords: [rec, ...(prev.hrSstRecords || [])],
    }));
    onLogAudit(
      `Registro SST (${sstTipo.toUpperCase()}) incluído`,
      'afastamento',
      `${rec.titulo}${emp ? ` · ${emp.nome}` : ''} · Emitido por ${rec.clinicaOuResponsavel || 'Clínica externa'}.`,
      selectedClient.id,
    );
    setSstTitulo('');
    setSstObs('');
    onNotify('Registro de SST salvo com controle de validade e LGPD.', 'success');
  };

  const handleDeleteSst = (id: string) => {
    onUpdateState((prev) => ({
      ...prev,
      hrSstRecords: (prev.hrSstRecords || []).filter((s) => s.id !== id),
    }));
    onNotify('Registro SST removido.', 'info');
  };

  const updateEmployeeBenefits = (patch: Partial<NonNullable<typeof selectedBenEmp>>) => {
    if (!selectedBenEmp) return;
    onUpdateState((prev) => ({
      ...prev,
      hrEmployees: (prev.hrEmployees || []).map((e) =>
        e.id === selectedBenEmp.id ? { ...e, ...patch, atualizadoEm: today } : e,
      ),
    }));
    onLogAudit(
      `Benefícios e descontos atualizados para ${selectedBenEmp.nome}`,
      'cadastro',
      'Alteração refletida automaticamente no próximo cálculo de folha.',
      selectedClient.id,
    );
    onNotify(`Benefícios/descontos de ${selectedBenEmp.nome} salvos!`, 'success');
  };

  return (
    <div className="space-y-4">
      <SectionGuideBanner
        title={`SST (Saúde e Segurança) e Benefícios — ${selectedClient.nome}`}
        description="Controle prazos de ASO, PGR, PCMSO, LTCAT, CAT, PPP e EPIs (sem gerar laudos médicos artificiais) e configure VT, VA/VR, planos, consignado e pensão alimentícia."
        tip="Dados de saúde (ASO/CAT) são sensíveis pela LGPD: detalhes clínicos ficam protegidos."
      />

      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setSubTab('sst')}
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition ${
            subTab === 'sst'
              ? 'bg-slate-900 text-white dark:bg-sky-600'
              : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <HeartPulse className="h-3.5 w-3.5" />
          SST, Exames e Laudos ({companySst.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('beneficios')}
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition ${
            subTab === 'beneficios'
              ? 'bg-slate-900 text-white dark:bg-sky-600'
              : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Wallet className="h-3.5 w-3.5" />
          Benefícios, Consignado e Pensão ({companyEmployees.length})
        </button>
      </div>

      {subTab === 'sst' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <form
            onSubmit={handleSaveSst}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5"
          >
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
              Registrar Documento / Exame de SST
            </h4>
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <strong>Integridade Médica:</strong> registre apenas ASOs e laudos realmente emitidos por clínica/médico do trabalho credenciado. O sistema nunca fabrica laudos médicos.
            </div>
            <FieldWithHint
              label="Tipo de Registro SST"
              hint="Escolha o documento ocupacional; eventos eSocial (S-2210, S-2220, S-2240) são vinculados automaticamente."
              required
            >
              <select
                value={sstTipo}
                onChange={(e) => setSstTipo(e.target.value as HrSstRecordType)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                {Object.entries(SST_TYPE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </FieldWithHint>
            <FieldWithHint
              label="Colaborador (quando individual)"
              hint="Obrigatório para ASO, CAT e EPI. Deixe 'Empresa Geral' para PGR, PCMSO e LTCAT."
            >
              <select
                value={sstEmpId}
                onChange={(e) => setSstEmpId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="">Empresa Geral ({selectedClient.nome})</option>
                {companyEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.nome} — {emp.cargo}
                  </option>
                ))}
              </select>
            </FieldWithHint>
            <FieldWithHint
              label="Título / Identificação"
              hint="Ex.: ASO Periódico 2026, PGR Matriz, Treinamento NR-35."
            >
              <input
                type="text"
                value={sstTitulo}
                onChange={(e) => setSstTitulo(e.target.value)}
                placeholder="Descrição curta do documento"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </FieldWithHint>
            <div className="grid grid-cols-2 gap-3">
              <FieldWithHint label="Data de Emissão" hint="Data constante no laudo/atestado.">
                <input
                  type="date"
                  value={sstDataEmissao}
                  onChange={(e) => setSstDataEmissao(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
              <FieldWithHint label="Data de Validade" hint="O calendário alerta 45 dias antes de vencer.">
                <input
                  type="date"
                  value={sstDataValidade}
                  onChange={(e) => setSstDataValidade(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FieldWithHint label="Clínica / Engenheiro / Médico" hint="Nome do profissional ou clínica emissora.">
                <input
                  type="text"
                  value={sstClinica}
                  onChange={(e) => setSstClinica(e.target.value)}
                  placeholder="Ex.: MedTrab Clínica"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
              <FieldWithHint label="CRM / CREA / Nº CA" hint="Registro profissional do emissor (exigido no S-2220).">
                <input
                  type="text"
                  value={sstCrm}
                  onChange={(e) => setSstCrm(e.target.value)}
                  placeholder="Ex.: CRM-AC 1234"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </FieldWithHint>
            </div>
            {sstTipo === 'aso' && (
              <FieldWithHint label="Resultado do ASO" hint="Informação obrigatória para eSocial S-2220.">
                <select
                  value={sstResultado}
                  onChange={(e) => setSstResultado(e.target.value as typeof sstResultado)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="apto">Apto</option>
                  <option value="apto_com_restricoes">Apto com restrições</option>
                  <option value="inapto">Inapto</option>
                </select>
              </FieldWithHint>
            )}
            <FieldWithHint
              label="Observações (Restrito LGPD)"
              hint="Visível integralmente somente ao Auditor Master quando for dado sensível de saúde."
            >
              <input
                type="text"
                value={sstObs}
                onChange={(e) => setSstObs(e.target.value)}
                placeholder="Ex.: Protocolo CAT, exames complementares"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </FieldWithHint>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Registrar Controle de SST
            </button>
          </form>

          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
              Prontuário de SST — {selectedClient.nome}
            </h4>
            {companySst.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
                Nenhum documento SST cadastrado. Registre PGR, PCMSO, ASOs e entregas de EPI ao lado.
              </p>
            ) : (
              companySst.map((rec) => {
                const expired = Boolean(rec.dataValidade && rec.dataValidade < today);
                return (
                  <div
                    key={rec.id}
                    className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[10px] font-bold uppercase text-sky-700 dark:text-sky-400">
                          {rec.tipo.toUpperCase()}
                        </span>
                        {rec.eventoEsocial && (
                          <span className="font-mono text-[10px] text-slate-500">
                            eSocial {rec.eventoEsocial}
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-bold ${
                            expired
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {expired ? 'VENCIDO' : 'VIGENTE'}
                        </span>
                      </div>
                      <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                        {rec.titulo}
                        {rec.funcionarioNome ? ` — ${rec.funcionarioNome}` : ''}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Emissão: {formatDate(rec.dataEmissao)}
                        {rec.dataValidade ? ` · Validade: ${formatDate(rec.dataValidade)}` : ''}
                        {rec.clinicaOuResponsavel ? ` · ${rec.clinicaOuResponsavel}` : ''}
                        {rec.crmOuRegistro ? ` (${rec.crmOuRegistro})` : ''}
                      </p>
                      {rec.observacoes && (
                        <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400">
                          {rec.dadoSensivelLgpd && !isAuditorMaster ? (
                            <>
                              <Lock className="h-3 w-3 text-amber-600" />
                              Observação clínica protegida por LGPD (visível ao Auditor Master).
                            </>
                          ) : (
                            rec.observacoes
                          )}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`Remover registro SST ${rec.titulo}`}
                      onClick={() => handleDeleteSst(rec.id)}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:text-rose-600 dark:border-slate-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                Configuração de Benefícios, Consignado e Pensão Alimentícia
              </h4>
              <p className="text-[11px] text-slate-500">
                Os valores salvos aqui entram automaticamente na folha de pagamento mensal do colaborador.
              </p>
            </div>
            <select
              value={selectedBenEmp?.id || ''}
              onChange={(e) => setBenEmpId(e.target.value)}
              aria-label="Selecionar colaborador para benefícios"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {companyEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.nome} ({brl(emp.salario)})
                </option>
              ))}
            </select>
          </div>

          {!selectedBenEmp ? (
            <p className="py-8 text-center text-xs text-slate-500">
              Cadastre ao menos um funcionário ativo para configurar benefícios.
            </p>
          ) : (
            <BenefitsEditorForm
              key={selectedBenEmp.id}
              employee={selectedBenEmp}
              onSave={updateEmployeeBenefits}
            />
          )}
        </div>
      )}
    </div>
  );
};

const BenefitsEditorForm: React.FC<{
  employee: AppState['hrEmployees'][number];
  onSave: (patch: Partial<AppState['hrEmployees'][number]>) => void;
}> = ({ employee, onSave }) => {
  const b = employee.beneficios || {};
  const [vtAtivo, setVtAtivo] = useState(Boolean(b.valeTransporte ?? employee.valeTransporte));
  const [vtValor, setVtValor] = useState(String(b.vtValorMensal ?? ''));
  const [vaDesc, setVaDesc] = useState(String(b.vaDescontoMensal ?? ''));
  const [vrDesc, setVrDesc] = useState(String(b.vrDescontoMensal ?? ''));
  const [saudeDesc, setSaudeDesc] = useState(String(b.planoSaudeDesconto ?? ''));
  const [odontoDesc, setOdontoDesc] = useState(String(b.planoOdontoDesconto ?? ''));
  const [seguroDesc, setSeguroDesc] = useState(String(b.seguroVidaDesconto ?? ''));
  const [crecheVal, setCrecheVal] = useState(String(b.auxilioCrecheValor ?? ''));
  const [pensaoPct, setPensaoPct] = useState(String(employee.pensaoAlimenticiaPercent ?? ''));
  const [pensaoFix, setPensaoFix] = useState(String(employee.pensaoAlimenticiaValor ?? ''));
  const [consignado, setConsignado] = useState(String(employee.emprestimoConsignadoParcela ?? ''));

  const num = (v: string) => {
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      valeTransporte: vtAtivo,
      beneficios: {
        ...b,
        valeTransporte: vtAtivo,
        vtValorMensal: num(vtValor),
        vaDescontoMensal: num(vaDesc),
        vrDescontoMensal: num(vrDesc),
        planoSaudeDesconto: num(saudeDesc),
        planoOdontoDesconto: num(odontoDesc),
        seguroVidaDesconto: num(seguroDesc),
        auxilioCrecheValor: num(crecheVal),
      },
      pensaoAlimenticiaPercent: num(pensaoPct),
      pensaoAlimenticiaValor: num(pensaoFix),
      emprestimoConsignadoParcela: num(consignado),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FieldWithHint
          label="Vale-Transporte (Lei 7.418/85)"
          hint="Desconta até 6% do salário base (ou o valor efetivo se menor)."
        >
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={vtAtivo}
              onChange={(e) => setVtAtivo(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            <input
              type="number"
              step="0.01"
              value={vtValor}
              onChange={(e) => setVtValor(e.target.value)}
              disabled={!vtAtivo}
              placeholder="Custo mensal R$"
              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </FieldWithHint>

        <FieldWithHint label="Desc. Vale-Alimentação (R$)" hint="Parcela descontada do colaborador (PAT).">
          <input
            type="number"
            step="0.01"
            value={vaDesc}
            onChange={(e) => setVaDesc(e.target.value)}
            placeholder="0,00"
            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </FieldWithHint>

        <FieldWithHint label="Desc. Vale-Refeição (R$)" hint="Parcela descontada de VR em folha.">
          <input
            type="number"
            step="0.01"
            value={vrDesc}
            onChange={(e) => setVrDesc(e.target.value)}
            placeholder="0,00"
            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </FieldWithHint>

        <FieldWithHint label="Auxílio-Creche (Provento R$)" hint="Valor reembolsado — isento de INSS/IRRF/FGTS.">
          <input
            type="number"
            step="0.01"
            value={crecheVal}
            onChange={(e) => setCrecheVal(e.target.value)}
            placeholder="0,00"
            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </FieldWithHint>

        <FieldWithHint label="Plano de Saúde (Desc. R$)" hint="Coparticipação ou mensalidade do titular/dep.">
          <input
            type="number"
            step="0.01"
            value={saudeDesc}
            onChange={(e) => setSaudeDesc(e.target.value)}
            placeholder="0,00"
            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </FieldWithHint>

        <FieldWithHint label="Plano Odontológico (R$)" hint="Valor mensal descontado em folha.">
          <input
            type="number"
            step="0.01"
            value={odontoDesc}
            onChange={(e) => setOdontoDesc(e.target.value)}
            placeholder="0,00"
            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </FieldWithHint>

        <FieldWithHint label="Seguro de Vida (R$)" hint="Desconto autorizado em folha.">
          <input
            type="number"
            step="0.01"
            value={seguroDesc}
            onChange={(e) => setSeguroDesc(e.target.value)}
            placeholder="0,00"
            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </FieldWithHint>

        <FieldWithHint label="Empréstimo Consignado (R$)" hint="Parcela mensal eConsignado/convênio bancário.">
          <input
            type="number"
            step="0.01"
            value={consignado}
            onChange={(e) => setConsignado(e.target.value)}
            placeholder="0,00"
            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </FieldWithHint>
      </div>

      <div className="grid grid-cols-1 gap-3 rounded-lg border border-sky-200 bg-sky-50/50 p-3 dark:border-sky-900/60 dark:bg-sky-950/20 sm:grid-cols-2">
        <FieldWithHint
          label="Pensão Alimentícia — Percentual (%)"
          hint="Conforme ofício judicial (dedutível automaticamente da base do IRRF)."
        >
          <input
            type="number"
            step="0.1"
            value={pensaoPct}
            onChange={(e) => setPensaoPct(e.target.value)}
            placeholder="Ex.: 20"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </FieldWithHint>
        <FieldWithHint
          label="Pensão Alimentícia — Valor Fixo (R$)"
          hint="Use se o ofício definir valor fixo em reais (ignorado se % estiver preenchido)."
        >
          <input
            type="number"
            step="0.01"
            value={pensaoFix}
            onChange={(e) => setPensaoFix(e.target.value)}
            placeholder="Ex.: 450,00"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </FieldWithHint>
      </div>

      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <ShieldAlert className="h-3.5 w-3.5 text-sky-600" />
          Pensão alimentícia reduz automaticamente a base de cálculo do IRRF na folha e no 13º.
        </p>
        <button
          type="submit"
          className="whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-700"
        >
          Salvar Benefícios do Colaborador
        </button>
      </div>
    </form>
  );
};
