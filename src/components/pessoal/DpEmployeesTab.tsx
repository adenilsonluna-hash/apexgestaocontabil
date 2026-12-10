import { FormEvent, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileEdit,
  History,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AppState,
  HrContractType,
  HrDependent,
  HrEmployee,
  HrEmployeeStatus,
  HrFunctionalEventType,
  HrRequestStatus,
  StructuredAddress,
} from '../../types/apex';
import {
  createEmptyAddress,
  formatStructuredAddress,
  hasStructuredAddressData,
  normalizeStructuredAddress,
  resolveAddressForEdit,
} from '../../utils/address';
import { formatBrPhone, formatCpf, onlyDigits, validateCpf } from '../../utils/brDocuments';
import {
  checkEmployeeCpfConflict,
  COMMON_CBO_SUGGESTIONS,
  DP_MINIMUM_WAGE,
  DP_OFFICIAL_PORTALS,
  ESOCIAL_CATEGORIES,
  generateNextMatricula,
  maskCpfLgpd,
  validatePisNis,
} from '../../utils/dpCalculations';
import { brl, formatDate, todayIso, uid } from '../../utils/format';
import {
  HR_CONTRACT_LABELS,
  HR_EMPLOYEE_STATUS_LABELS,
  HR_REQUEST_STATUS_LABELS,
  transitionHrRequest,
} from '../../utils/hr';
import { evaluateSalarioFamilia } from '../../utils/dpRulesEngine';
import { AddressFields } from '../AddressFields';
import { Modal } from '../Modal';
import { SectionGuideBanner } from './DpFieldHelp';

interface DpEmployeesTabProps {
  state: AppState;
  selectedClientId: string;
  actorName: string;
  actorRole: string;
  canEdit: boolean;
  canDelete: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onLogDpAudit: (params: {
    clientId: string;
    operacao: string;
    moduloInterno: string;
    alvo?: string;
    detalhes?: string;
  }) => void;
  onQueueEsocialForEmployee: (employee: HrEmployee, code: 'S-2200' | 'S-2205' | 'S-2206') => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

interface CpfLookupFeedback {
  loading: boolean;
  valid?: boolean;
  fonte?: string;
  message?: string;
  lgpdRestricted?: boolean;
  officialLinks?: { rfbCpf: string; qualificacaoEsocial: string; esocialWeb: string };
}

const STATUS_STYLE: Record<HrEmployeeStatus, string> = {
  ativo: 'text-emerald-700 dark:text-emerald-400',
  em_admissao: 'text-amber-700 dark:text-amber-400',
  ferias: 'text-sky-700 dark:text-sky-400',
  afastado: 'text-orange-700 dark:text-orange-400',
  em_rescisao: 'text-rose-700 dark:text-rose-400',
  desligado: 'text-slate-500 dark:text-slate-400',
};

export function DpEmployeesTab({
  state,
  selectedClientId,
  actorName,
  actorRole,
  canEdit,
  canDelete,
  onUpdateState,
  onLogDpAudit,
  onQueueEsocialForEmployee,
  onNotify,
}: DpEmployeesTabProps) {
  const today = todayIso();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | HrEmployeeStatus>('');
  const [showUnmaskedCpf, setShowUnmaskedCpf] = useState(false);

  // Employee Form Modal (Smart CPF Admission / Edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formStep, setFormStep] = useState<'pessoal' | 'contrato' | 'dependentes_banco'>('pessoal');
  const [cpfLookup, setCpfLookup] = useState<CpfLookupFeedback>({ loading: false });
  const [allowMultiBondConfirmed, setAllowMultiBondConfirmed] = useState(false);

  // Form fields
  const [cli, setCli] = useState(selectedClientId || state.c[0]?.id || '');
  const [matricula, setMatricula] = useState('');
  const [cpf, setCpf] = useState('');
  const [nome, setNome] = useState('');
  const [rg, setRg] = useState('');
  const [pis, setPis] = useState('');
  const [ctps, setCtps] = useState('');
  const [ctpsSerie, setCtpsSerie] = useState('');
  const [ctpsUf, setCtpsUf] = useState('AC');
  const [dataNascimento, setDataNascimento] = useState('');
  const [sexo, setSexo] = useState<'M' | 'F' | 'O'>('F');
  const [estadoCivil, setEstadoCivil] = useState('Solteiro(a)');
  const [nomeMae, setNomeMae] = useState('');
  const [email, setEmail] = useState('');
  const [telefone, setTelefone] = useState('');
  const [address, setAddress] = useState<StructuredAddress>(createEmptyAddress);
  const [cargo, setCargo] = useState('');
  const [funcao, setFuncao] = useState('');
  const [cbo, setCbo] = useState('');
  const [departamento, setDepartamento] = useState('');
  const [sindicato, setSindicato] = useState('');
  const [estabelecimento, setEstabelecimento] = useState('Matriz');
  const [lotacaoTributaria, setLotacaoTributaria] = useState('LOT-001');
  const [categoriaEsocial, setCategoriaEsocial] = useState('101');
  const [tipoContrato, setTipoContrato] = useState<HrContractType>('clt');
  const [dataAdmissao, setDataAdmissao] = useState(today);
  const [salario, setSalario] = useState('');
  const [jornada, setJornada] = useState('44h semanais — Seg a Sex 08h às 18h');
  const [cargaHorariaMensal, setCargaHorariaMensal] = useState('220');
  const [insalubridadeGrau, setInsalubridadeGrau] = useState<'nenhum' | 'minimo' | 'medio' | 'maximo'>('nenhum');
  const [periculosidade, setPericulosidade] = useState(false);
  const [escalaTrabalho, setEscalaTrabalho] = useState<'padrao' | '12x36' | '6x1' | '5x2' | 'parcial' | 'intermitente'>('5x2');
  const [ratAliquota, setRatAliquota] = useState('2');
  const [fapFator, setFapFator] = useState('1');
  const [pcd, setPcd] = useState(false);
  const [status, setStatus] = useState<HrEmployeeStatus>('ativo');
  const [vt, setVt] = useState(false);
  const [vtValor, setVtValor] = useState('');
  const [va, setVa] = useState(false);
  const [vaValor, setVaValor] = useState('');
  const [planoSaude, setPlanoSaude] = useState(false);
  const [planoSaudeDesc, setPlanoSaudeDesc] = useState('');
  const [banco, setBanco] = useState('');
  const [agencia, setAgencia] = useState('');
  const [conta, setConta] = useState('');
  const [pixChave, setPixChave] = useState('');
  const [dependentesLista, setDependentesLista] = useState<HrDependent[]>([]);
  const [depNome, setDepNome] = useState('');
  const [depCpf, setDepCpf] = useState('');
  const [depNasc, setDepNasc] = useState('');
  const [depParentesco, setDepParentesco] = useState<HrDependent['parentesco']>('filho');
  const [depIrrf, setDepIrrf] = useState(true);
  const [depSf, setDepSf] = useState(true);
  const [depInvalido, setDepInvalido] = useState(false);
  const [depCertidaoOk, setDepCertidaoOk] = useState(true);
  const [depVacinaOk, setDepVacinaOk] = useState(true);
  const [depEscolarOk, setDepEscolarOk] = useState(true);
  const [observacoes, setObservacoes] = useState('');
  const [queueEsocialOnSave, setQueueEsocialOnSave] = useState(true);

  // Contract Alteration Modal
  const [alterEmp, setAlterEmp] = useState<HrEmployee | null>(null);
  const [alterTipo, setAlterTipo] = useState<HrFunctionalEventType>('reajuste_salarial');
  const [alterCargo, setAlterCargo] = useState('');
  const [alterSalario, setAlterSalario] = useState('');
  const [alterJornada, setAlterJornada] = useState('');
  const [alterDesc, setAlterDesc] = useState('');
  const [alterData, setAlterData] = useState(today);

  // History / Details Drawer Modal
  const [historyEmp, setHistoryEmp] = useState<HrEmployee | null>(null);

  const clientsById = useMemo(
    () => new Map(state.c.map((c) => [c.id, c])),
    [state.c],
  );

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (state.hrEmployees || [])
      .filter((emp) => {
        if (selectedClientId && emp.cli !== selectedClientId) return false;
        if (statusFilter && emp.status !== statusFilter) return false;
        if (!q) return true;
        const companyName = (clientsById.get(emp.cli)?.nome || '').toLowerCase();
        return (
          emp.nome.toLowerCase().includes(q) ||
          emp.cpf.toLowerCase().includes(q) ||
          (emp.matricula || '').toLowerCase().includes(q) ||
          emp.cargo.toLowerCase().includes(q) ||
          companyName.includes(q)
        );
      })
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [state.hrEmployees, selectedClientId, statusFilter, search, clientsById]);

  const openRequests = useMemo(
    () =>
      (state.hrRequests || []).filter(
        (r) =>
          (!selectedClientId || r.cli === selectedClientId) &&
          (r.status === 'pendente' || r.status === 'em_analise'),
      ),
    [state.hrRequests, selectedClientId],
  );

  const cpfConflict = useMemo(
    () =>
      checkEmployeeCpfConflict(
        state.hrEmployees || [],
        state.c,
        cpf,
        cli,
        editingId || undefined,
      ),
    [state.hrEmployees, state.c, cpf, cli, editingId],
  );

  const resetFormForCreate = () => {
    const defaultCli = selectedClientId || state.c[0]?.id || '';
    setEditingId(null);
    setFormStep('pessoal');
    setCpfLookup({ loading: false });
    setAllowMultiBondConfirmed(false);
    setCli(defaultCli);
    setMatricula(defaultCli ? generateNextMatricula(state.hrEmployees || [], defaultCli) : 'MAT-0001');
    setCpf('');
    setNome('');
    setRg('');
    setPis('');
    setCtps('');
    setCtpsSerie('');
    setCtpsUf('AC');
    setDataNascimento('');
    setSexo('F');
    setEstadoCivil('Solteiro(a)');
    setNomeMae('');
    setEmail('');
    setTelefone('');
    setAddress(createEmptyAddress());
    setCargo('');
    setFuncao('');
    setCbo('');
    setDepartamento('');
    setSindicato('');
    setEstabelecimento('Matriz');
    setLotacaoTributaria('LOT-001');
    setCategoriaEsocial('101');
    setTipoContrato('clt');
    setDataAdmissao(today);
    setSalario('');
    setJornada('44h semanais — Seg a Sex 08h às 18h');
    setCargaHorariaMensal('220');
    setInsalubridadeGrau('nenhum');
    setPericulosidade(false);
    setEscalaTrabalho('5x2');
    setRatAliquota('2');
    setFapFator('1');
    setPcd(false);
    setStatus('ativo');
    setVt(false);
    setVtValor('');
    setVa(false);
    setVaValor('');
    setPlanoSaude(false);
    setPlanoSaudeDesc('');
    setBanco('');
    setAgencia('');
    setConta('');
    setPixChave('');
    setDependentesLista([]);
    setDepSf(true);
    setDepInvalido(false);
    setDepCertidaoOk(true);
    setDepVacinaOk(true);
    setDepEscolarOk(true);
    setObservacoes('');
    setQueueEsocialOnSave(true);
    setModalOpen(true);
  };

  const openEditEmployee = (emp: HrEmployee) => {
    setEditingId(emp.id);
    setFormStep('pessoal');
    setCpfLookup({ loading: false });
    setAllowMultiBondConfirmed(true);
    setCli(emp.cli);
    setMatricula(emp.matricula || generateNextMatricula(state.hrEmployees || [], emp.cli));
    setCpf(emp.cpf);
    setNome(emp.nome);
    setRg(emp.rg || '');
    setPis(emp.pis || '');
    setCtps(emp.ctps || '');
    setCtpsSerie(emp.ctpsSerie || '');
    setCtpsUf(emp.ctpsUf || 'AC');
    setDataNascimento(emp.dataNascimento || '');
    setSexo(emp.sexo || 'F');
    setEstadoCivil(emp.estadoCivil || 'Solteiro(a)');
    setNomeMae(emp.nomeMae || '');
    setEmail(emp.email || '');
    setTelefone(emp.telefone || '');
    setAddress(resolveAddressForEdit(emp.enderecoDetalhado, emp.endereco));
    setCargo(emp.cargo);
    setFuncao(emp.funcao || '');
    setCbo(emp.cbo || '');
    setDepartamento(emp.departamento || '');
    setSindicato(emp.sindicato || '');
    setEstabelecimento(emp.estabelecimento || 'Matriz');
    setLotacaoTributaria(emp.lotacaoTributaria || 'LOT-001');
    setCategoriaEsocial(emp.categoriaEsocial || '101');
    setTipoContrato(emp.tipoContrato);
    setDataAdmissao(emp.dataAdmissao);
    setSalario(String(emp.salario || 0));
    setJornada(emp.jornada || '44h semanais — Seg a Sex 08h às 18h');
    setCargaHorariaMensal(String(emp.cargaHorariaMensal || 220));
    setInsalubridadeGrau(emp.insalubridadeGrau || 'nenhum');
    setPericulosidade(Boolean(emp.periculosidade));
    const rawEscala = emp.escalaTrabalho;
    setEscalaTrabalho(
      rawEscala === 'escala_12x36' || rawEscala === '12x36'
        ? '12x36'
        : rawEscala === 'tempo_parcial' || rawEscala === 'parcial'
          ? 'parcial'
          : rawEscala === 'intermitente'
            ? 'intermitente'
            : rawEscala === '6x1' || rawEscala === 'revezamento'
              ? '6x1'
              : '5x2',
    );
    setRatAliquota(emp.ratAliquota !== undefined ? String(emp.ratAliquota) : '2');
    setFapFator(emp.fapFator !== undefined ? String(emp.fapFator) : '1');
    setPcd(Boolean(emp.pcd));
    setStatus(emp.status);
    setVt(Boolean(emp.beneficios?.valeTransporte ?? emp.valeTransporte));
    setVtValor(emp.beneficios?.vtValorMensal ? String(emp.beneficios.vtValorMensal) : '');
    setVa(Boolean(emp.beneficios?.valeAlimentacao ?? emp.valeAlimentacao));
    setVaValor(emp.beneficios?.vaValorMensal ? String(emp.beneficios.vaValorMensal) : '');
    setPlanoSaude(Boolean(emp.beneficios?.planoSaude));
    setPlanoSaudeDesc(
      emp.beneficios?.planoSaudeDesconto ? String(emp.beneficios.planoSaudeDesconto) : '',
    );
    setBanco(emp.dadosBancarios?.banco || emp.bancoDados || '');
    setAgencia(emp.dadosBancarios?.agencia || '');
    setConta(emp.dadosBancarios?.conta || '');
    setPixChave(emp.dadosBancarios?.pixChave || '');
    setDependentesLista(emp.dependentesLista || []);
    setDepSf(true);
    setDepInvalido(false);
    setDepCertidaoOk(true);
    setDepVacinaOk(true);
    setDepEscolarOk(true);
    setObservacoes(emp.observacoes || '');
    setQueueEsocialOnSave(false);
    setModalOpen(true);
  };

  const handleSmartCpfLookup = async () => {
    const digits = onlyDigits(cpf);
    if (!validateCpf(digits)) {
      setCpfLookup({
        loading: false,
        valid: false,
        message: 'CPF inválido. Informe os 11 dígitos corretamente antes de consultar.',
      });
      return;
    }

    setCpf(formatCpf(digits));
    setCpfLookup({ loading: true });

    try {
      const response = await fetch(`/api/pessoal/cpf-lookup/${digits}`, {
        headers: {
          'X-Apex-Role': actorRole,
          'X-Apex-Actor': actorName,
        },
      });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        setCpfLookup({
          loading: false,
          valid: false,
          message: json.error || 'Falha ao validar CPF no servidor.',
        });
        return;
      }

      const data = json.data;
      if (data.nome && !nome) setNome(data.nome);
      if (data.dataNascimento && !dataNascimento) setDataNascimento(data.dataNascimento);
      if (data.pis && !pis) setPis(data.pis);
      if (data.nomeMae && !nomeMae) setNomeMae(data.nomeMae);

      // Prefill personal data from legitimate other-company bond in APEX base if available
      const existingPerson = (state.hrEmployees || []).find(
        (e) => onlyDigits(e.cpf) === digits && (!editingId || e.id !== editingId),
      );
      if (existingPerson && !nome) {
        setNome(existingPerson.nome);
        if (existingPerson.rg && !rg) setRg(existingPerson.rg);
        if (existingPerson.pis && !pis) setPis(existingPerson.pis);
        if (existingPerson.dataNascimento && !dataNascimento) setDataNascimento(existingPerson.dataNascimento);
        if (existingPerson.email && !email) setEmail(existingPerson.email);
        if (existingPerson.telefone && !telefone) setTelefone(existingPerson.telefone);
        if (existingPerson.nomeMae && !nomeMae) setNomeMae(existingPerson.nomeMae);
      }

      setCpfLookup({
        loading: false,
        valid: true,
        fonte: data.fonte,
        message: data.message,
        lgpdRestricted: data.lgpdRestricted,
        officialLinks: data.officialLinks,
      });

      onLogDpAudit({
        clientId: cli || selectedClientId || state.c[0]?.id || '',
        operacao: 'Consulta inteligente de CPF (RFB/eSocial)',
        moduloInterno: 'Cadastro de Funcionários',
        alvo: maskCpfLgpd(digits),
        detalhes: data.fonte,
      });
    } catch {
      setCpfLookup({
        loading: false,
        valid: true,
        message: 'CPF validado matematicamente. Não foi possível contatar o serviço remoto no momento.',
      });
    }
  };

  const handleAddDependent = () => {
    if (!depNome.trim() || !depNasc) {
      onNotify('Informe o nome e a data de nascimento do dependente.');
      return;
    }
    const eligibleParentesco = depParentesco === 'filho' || depParentesco === 'tutelado';
    setDependentesLista((prev) => [
      ...prev,
      {
        id: uid(),
        nome: depNome.trim(),
        cpf: depCpf ? formatCpf(depCpf) : undefined,
        dataNascimento: depNasc,
        parentesco: depParentesco,
        deducaoIrrf: depIrrf,
        salarioFamilia: eligibleParentesco ? depSf : false,
        invalido: depInvalido,
        certidaoNascimentoOk: depCertidaoOk,
        cadernetaVacinaOk: depVacinaOk,
        comprovanteEscolarOk: depEscolarOk,
      },
    ]);
    setDepNome('');
    setDepCpf('');
    setDepNasc('');
    setDepInvalido(false);
  };

  const liveSalarioFamiliaPreview = useMemo(() => {
    const salNum = Number(String(salario || '0').replace(',', '.')) || 0;
    return evaluateSalarioFamilia({
      remuneracaoMensal: salNum,
      competencia: today.slice(0, 7),
      tipoContrato,
      dependentesLista,
    });
  }, [salario, today, tipoContrato, dependentesLista]);

  const handleSaveEmployee = (e: FormEvent) => {
    e.preventDefault();
    if (!cli) {
      onNotify('Selecione a empresa cliente empregadora.');
      return;
    }
    if (!nome.trim() || !cargo.trim()) {
      onNotify('Preencha nome completo e cargo do colaborador.');
      return;
    }
    if (!validateCpf(cpf)) {
      onNotify('Informe um CPF válido (11 dígitos).');
      return;
    }
    if (pis.trim() && !validatePisNis(pis)) {
      onNotify('Número de PIS/NIS inválido. Confira o dígito verificador ou deixe em branco.');
      return;
    }
    if (cpfConflict.hasSameCompanyDuplicate) {
      onNotify(
        `Cadastro bloqueado: já existe vínculo ativo com este CPF na empresa selecionada (${cpfConflict.sameCompanyEmployee?.nome}).`,
      );
      return;
    }
    if (cpfConflict.otherCompanyBonds.length > 0 && !allowMultiBondConfirmed) {
      onNotify(
        'Confirme que se trata de um novo vínculo empregatício legítimo em empresa distinta antes de salvar.',
      );
      return;
    }

    const salarioNum = Number(salario.replace(',', '.')) || 0;
    const normalizedAddr = normalizeStructuredAddress(address);
    const hasAddr = hasStructuredAddressData(normalizedAddr);
    const formattedCpf = formatCpf(cpf);
    const companyName = clientsById.get(cli)?.nome || 'Empresa';

    const existingEmp = editingId
      ? (state.hrEmployees || []).find((item) => item.id === editingId)
      : undefined;

    const historyEvent = {
      id: uid(),
      data: today,
      tipo: (editingId ? 'alteracao_cadastral' : 'admissao') as HrFunctionalEventType,
      descricao: editingId
        ? `Atualização cadastral / contratual (${cargo.trim()} · ${brl(salarioNum)})`
        : `Admissão registrada em ${companyName} — ${cargo.trim()} (${HR_CONTRACT_LABELS[tipoContrato]})`,
      valorNovo: salarioNum,
      cargoNovo: cargo.trim(),
      usuario: actorName,
    };

    const nextEmployee: HrEmployee = {
      ...(existingEmp || {
        id: uid(),
        documentos: [],
        origem: 'escritorio' as const,
        criadoEm: today,
      }),
      cli,
      matricula: matricula.trim() || generateNextMatricula(state.hrEmployees || [], cli),
      nome: nome.trim(),
      cpf: formattedCpf,
      rg: rg.trim() || undefined,
      pis: pis.trim() || undefined,
      ctps: ctps.trim() || undefined,
      ctpsSerie: ctpsSerie.trim() || undefined,
      ctpsUf: ctpsUf.trim() || undefined,
      dataNascimento: dataNascimento || undefined,
      sexo,
      estadoCivil: estadoCivil.trim() || undefined,
      nomeMae: nomeMae.trim() || undefined,
      email: email.trim() || undefined,
      telefone: telefone.trim() ? formatBrPhone(telefone) : undefined,
      endereco: hasAddr ? formatStructuredAddress(normalizedAddr) : undefined,
      ...(hasAddr ? { enderecoDetalhado: normalizedAddr } : {}),
      cargo: cargo.trim(),
      funcao: funcao.trim() || undefined,
      cbo: cbo.trim() || undefined,
      departamento: departamento.trim() || undefined,
      sindicato: sindicato.trim() || undefined,
      estabelecimento: estabelecimento.trim() || undefined,
      lotacaoTributaria: lotacaoTributaria.trim() || undefined,
      categoriaEsocial,
      tipoContrato,
      dataAdmissao,
      salario: salarioNum,
      jornada: jornada.trim() || undefined,
      cargaHorariaMensal: Number(cargaHorariaMensal) || 220,
      escalaTrabalho,
      ratAliquota: Number(ratAliquota) || 2,
      fapFator: Number(fapFator) || 1,
      pcd,
      insalubridadeGrau,
      periculosidade,
      bancoDados: [banco, agencia && `Ag ${agencia}`, conta && `Cc ${conta}`].filter(Boolean).join(' · ') || undefined,
      dadosBancarios: {
        banco: banco.trim() || undefined,
        agencia: agencia.trim() || undefined,
        conta: conta.trim() || undefined,
        tipoConta: 'corrente',
        pixChave: pixChave.trim() || undefined,
      },
      dependentes: dependentesLista.filter((d) => d.deducaoIrrf).length,
      dependentesLista,
      valeTransporte: vt,
      valeAlimentacao: va,
      beneficios: {
        valeTransporte: vt,
        vtValorMensal: Number(vtValor) || 0,
        valeAlimentacao: va,
        vaValorMensal: Number(vaValor) || 0,
        planoSaude,
        planoSaudeDesconto: Number(planoSaudeDesc) || 0,
      },
      historicoFuncional: [historyEvent, ...(existingEmp?.historicoFuncional || [])],
      status,
      observacoes: observacoes.trim() || undefined,
      atualizadoEm: today,
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        hrEmployees: editingId
          ? (prev.hrEmployees || []).map((item) => (item.id === editingId ? nextEmployee : item))
          : [nextEmployee, ...(prev.hrEmployees || [])],
      }),
      editingId
        ? `Atualizou cadastro de funcionário ${nextEmployee.nome} (${companyName})`
        : `Admitiu funcionário ${nextEmployee.nome} em ${companyName}`,
    );

    onLogDpAudit({
      clientId: cli,
      operacao: editingId ? 'Alteração cadastral de funcionário' : 'Admissão de funcionário',
      moduloInterno: 'Funcionários & Admissões',
      alvo: `${nextEmployee.nome} (${maskCpfLgpd(nextEmployee.cpf)})`,
      detalhes: `${nextEmployee.cargo} · ${brl(nextEmployee.salario)}`,
    });

    if (queueEsocialOnSave) {
      onQueueEsocialForEmployee(nextEmployee, editingId ? 'S-2205' : 'S-2200');
    }

    setModalOpen(false);
    onNotify(
      editingId
        ? `Cadastro de ${nextEmployee.nome} atualizado com sucesso.`
        : `Funcionário ${nextEmployee.nome} vinculado à empresa ${companyName}.`,
      true,
    );
  };

  const handleSaveContractAlteration = (e: FormEvent) => {
    e.preventDefault();
    if (!alterEmp) return;
    const novoSal = Number(alterSalario.replace(',', '.')) || alterEmp.salario;
    const novoCargo = alterCargo.trim() || alterEmp.cargo;
    const novaJornada = alterJornada.trim() || alterEmp.jornada;

    const event = {
      id: uid(),
      data: alterData,
      tipo: alterTipo,
      descricao:
        alterDesc.trim() ||
        `Alteração contratual: ${alterEmp.cargo} (${brl(alterEmp.salario)}) → ${novoCargo} (${brl(novoSal)})`,
      valorAnterior: alterEmp.salario,
      valorNovo: novoSal,
      cargoAnterior: alterEmp.cargo,
      cargoNovo: novoCargo,
      usuario: actorName,
    };

    const updatedEmp: HrEmployee = {
      ...alterEmp,
      cargo: novoCargo,
      salario: novoSal,
      jornada: novaJornada,
      historicoFuncional: [event, ...(alterEmp.historicoFuncional || [])],
      atualizadoEm: today,
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        hrEmployees: (prev.hrEmployees || []).map((item) =>
          item.id === alterEmp.id ? updatedEmp : item,
        ),
      }),
      `Registrou alteração contratual de ${updatedEmp.nome}`,
    );

    onLogDpAudit({
      clientId: updatedEmp.cli,
      operacao: 'Alteração contratual / salarial (S-2206)',
      moduloInterno: 'Contratos de Trabalho',
      alvo: updatedEmp.nome,
      detalhes: `${brl(alterEmp.salario)} → ${brl(novoSal)}`,
    });

    onQueueEsocialForEmployee(updatedEmp, 'S-2206');
    setAlterEmp(null);
    onNotify('Alteração contratual registrada no histórico e evento S-2206 preparado.', true);
  };

  const handleTransitionRequest = (requestId: string, nextStatus: HrRequestStatus) => {
    onUpdateState((prev) => {
      const result = transitionHrRequest(prev.hrEmployees || [], prev.hrRequests || [], {
        requestId,
        status: nextStatus,
        responsavelEscritorio: actorName,
        today,
      });
      return {
        ...prev,
        hrEmployees: result.employees,
        hrRequests: result.requests,
      };
    }, `Atualizou solicitação DP para ${HR_REQUEST_STATUS_LABELS[nextStatus]}`);
    onNotify(`Solicitação atualizada para ${HR_REQUEST_STATUS_LABELS[nextStatus]}.`, true);
  };

  const handleDeleteEmployee = (emp: HrEmployee) => {
    if (!canDelete) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        hrEmployees: (prev.hrEmployees || []).filter((item) => item.id !== emp.id),
      }),
      `Excluiu cadastro de funcionário ${emp.nome}`,
    );
    onLogDpAudit({
      clientId: emp.cli,
      operacao: 'Exclusão de cadastro de funcionário',
      moduloInterno: 'Funcionários & Admissões',
      alvo: `${emp.nome} (${maskCpfLgpd(emp.cpf)})`,
    });
    onNotify(`Cadastro de ${emp.nome} removido.`, true);
  };

  return (
    <div className="space-y-5" data-testid="dp-employees-panel">
      <SectionGuideBanner
        title="Empresas e Funcionários — Cadastro Trabalhista"
        description="Cadastre colaboradores por CPF, configure dependentes (IRRF e Salário-Família automático 2026), jornada, RAT/FAP e acompanhe o histórico funcional isolado por empresa."
        tip="Clique em 'Nova Admissão / Funcionário' abaixo para cadastrar; cada funcionário fica vinculado apenas à empresa empregadora selecionada."
      />
      {/* Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <label className="relative flex-1 max-w-sm">
            <Search
              className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar funcionário, CPF, matrícula ou cargo..."
              aria-label="Buscar funcionário"
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            />
          </label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as '' | HrEmployeeStatus)}
            aria-label="Filtrar por situação do funcionário"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100"
          >
            <option value="">Todas as situações</option>
            {Object.entries(HR_EMPLOYEE_STATUS_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowUnmaskedCpf((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            {showUnmaskedCpf ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{showUnmaskedCpf ? 'Ocultar CPFs (LGPD)' : 'Exibir CPFs'}</span>
          </button>
        </div>

        {canEdit && (
          <button
            type="button"
            data-testid="dp-new-employee-btn"
            onClick={resetFormForCreate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition whitespace-nowrap cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nova Admissão / Funcionário</span>
          </button>
        )}
      </div>

      {/* Pending Requests from Client Portal (preserved workflow) */}
      {openRequests.length > 0 && (
        <section className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-2.5">
          <div className="text-xs font-bold text-amber-900 dark:text-amber-300">
            Solicitações Abertas de Admissão / Rescisão ({openRequests.length})
          </div>
          <div className="divide-y divide-amber-200/70 dark:divide-amber-900/40">
            {openRequests.map((req) => (
              <div
                key={req.id}
                className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {req.tipo === 'admissao' ? 'Admissão' : 'Rescisão'} · {req.funcionarioNome}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {' '}
                    · {clientsById.get(req.cli)?.nome || 'Empresa'} · Data prevista{' '}
                    {formatDate(req.dataPrevista)}
                  </span>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTransitionRequest(req.id, 'concluido')}
                      className="px-2.5 py-1 rounded-md bg-emerald-700 text-white text-[11px] font-semibold hover:bg-emerald-800 cursor-pointer"
                    >
                      Efetivar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTransitionRequest(req.id, 'cancelado')}
                      className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Employees Table */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-900 dark:text-white">
            Quadro de Funcionários ({filteredEmployees.length})
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            {selectedClientId
              ? `Isolado em: ${clientsById.get(selectedClientId)?.nome || 'Empresa'}`
              : 'Visão consolidada do escritório (cada vínculo pertence a uma única empresa)'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs" data-testid="dp-employees-table">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">Colaborador / CPF</th>
                <th className="py-2.5 px-3">Empresa Empregadora</th>
                <th className="py-2.5 px-3">Cargo / CBO</th>
                <th className="py-2.5 px-3">Vínculo / Admissão</th>
                <th className="py-2.5 px-3 text-right">Salário Base</th>
                <th className="py-2.5 px-3">Situação</th>
                <th className="py-2.5 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    Nenhum funcionário cadastrado neste escopo. Clique em &ldquo;Nova Admissão / Funcionário&rdquo; para iniciar o cadastro inteligente por CPF.
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((emp) => {
                  const company = clientsById.get(emp.cli);
                  return (
                    <tr
                      key={emp.id}
                      data-testid={`dp-emp-row-${emp.id}`}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {emp.nome}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {emp.matricula || 'S/MAT'} · {showUnmaskedCpf ? emp.cpf : maskCpfLgpd(emp.cpf)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {company?.nome || 'Empresa não vinculada'}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500">
                          {company?.codigo || '—'} · {company?.doc || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-slate-800 dark:text-slate-200">{emp.cargo}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {emp.cbo ? `CBO ${emp.cbo}` : 'CBO não informado'}
                          {emp.departamento ? ` · ${emp.departamento}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-slate-800 dark:text-slate-200">
                          {HR_CONTRACT_LABELS[emp.tipoContrato]}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500">
                          Adm. {formatDate(emp.dataAdmissao)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                        {brl(emp.salario)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`font-semibold ${STATUS_STYLE[emp.status]}`}>
                          {HR_EMPLOYEE_STATUS_LABELS[emp.status]}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setHistoryEmp(emp)}
                            title="Histórico funcional e ficha"
                            aria-label={`Histórico de ${emp.nome}`}
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <History className="h-3.5 w-3.5" />
                          </button>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setAlterEmp(emp);
                                  setAlterCargo(emp.cargo);
                                  setAlterSalario(String(emp.salario));
                                  setAlterJornada(emp.jornada || '');
                                  setAlterDesc('');
                                  setAlterData(today);
                                }}
                                title="Alteração contratual / salarial (S-2206)"
                                aria-label={`Alterar contrato de ${emp.nome}`}
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <FileEdit className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditEmployee(emp)}
                                title="Editar cadastro completo"
                                aria-label={`Editar ${emp.nome}`}
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDeleteEmployee(emp)}
                              title="Excluir cadastro"
                              aria-label={`Excluir ${emp.nome}`}
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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

      {/* Smart CPF Admission / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Editar Cadastro Trabalhista do Funcionário' : 'Admissão e Cadastro Inteligente por CPF'}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveEmployee} className="space-y-4">
          {/* Employer & Smart CPF Lookup Row */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Empresa Empregadora *
                </label>
                <select
                  value={cli}
                  onChange={(e) => {
                    setCli(e.target.value);
                    if (!editingId) {
                      setMatricula(generateNextMatricula(state.hrEmployees || [], e.target.value));
                    }
                  }}
                  required
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                >
                  <option value="">Selecione a empresa...</option>
                  {state.c.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codigo ? `${c.codigo} · ` : ''}{c.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  CPF do Trabalhador *
                </label>
                <input
                  type="text"
                  data-testid="dp-emp-cpf-input"
                  value={cpf}
                  onChange={(e) => setCpf(e.target.value)}
                  onBlur={() => {
                    if (onlyDigits(cpf).length === 11) setCpf(formatCpf(cpf));
                  }}
                  placeholder="000.000.000-00"
                  required
                  className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>
              <div className="sm:col-span-3 flex items-end">
                <button
                  type="button"
                  data-testid="dp-cpf-lookup-btn"
                  onClick={handleSmartCpfLookup}
                  disabled={cpfLookup.loading}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 dark:bg-teal-700 hover:bg-slate-800 dark:hover:bg-teal-800 text-white text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  {cpfLookup.loading ? 'Consultando...' : 'Consultar CPF'}
                </button>
              </div>
            </div>

            {cpfLookup.message && (
              <div
                data-testid="dp-cpf-lookup-feedback"
                className={`text-xs rounded-md p-2.5 border ${
                  cpfLookup.valid
                    ? 'border-teal-200 dark:border-teal-800 bg-teal-50/60 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200'
                    : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
                }`}
              >
                <div className="flex items-start gap-2">
                  {cpfLookup.valid ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <p>{cpfLookup.message}</p>
                    {cpfLookup.valid && (
                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
                        <a
                          href={cpfLookup.officialLinks?.qualificacaoEsocial || DP_OFFICIAL_PORTALS.qualificacaoCadastral}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 underline"
                        >
                          Qualificação Cadastral eSocial <ExternalLink className="h-3 w-3" />
                        </a>
                        <a
                          href={cpfLookup.officialLinks?.rfbCpf || DP_OFFICIAL_PORTALS.rfbCpf}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 underline"
                        >
                          Receita Federal (CPF) <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Duplicate CPF Protection */}
            {cpfConflict.hasSameCompanyDuplicate && (
              <div
                data-testid="dp-cpf-duplicate-error"
                className="text-xs rounded-md p-2.5 border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 font-medium"
              >
                Cadastro duplicado bloqueado: o CPF informado já possui vínculo ativo nesta empresa (
                {cpfConflict.sameCompanyEmployee?.nome} — {cpfConflict.sameCompanyEmployee?.cargo}).
              </div>
            )}

            {!cpfConflict.hasSameCompanyDuplicate && cpfConflict.otherCompanyBonds.length > 0 && (
              <div className="text-xs rounded-md p-2.5 border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 space-y-1.5">
                <p className="font-semibold">
                  Trabalhador já cadastrado em outra(s) empresa(s) cliente(s):{' '}
                  {cpfConflict.otherCompanyBonds.map((b) => `${b.clientName} (${b.cargo})`).join(', ')}.
                </p>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowMultiBondConfirmed}
                    onChange={(e) => setAllowMultiBondConfirmed(e.target.checked)}
                  />
                  <span>Confirmo tratar-se de novo vínculo trabalhista distinto e legítimo nesta empresa.</span>
                </label>
              </div>
            )}
          </div>

          {/* Step Tabs */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit">
            {[
              { id: 'pessoal', label: '1. Dados Pessoais e Endereço' },
              { id: 'contrato', label: '2. Contrato, Cargo, CBO e eSocial' },
              { id: 'dependentes_banco', label: '3. Dependentes, Benefícios e Banco' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFormStep(tab.id as typeof formStep)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition whitespace-nowrap cursor-pointer ${
                  formStep === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {formStep === 'pessoal' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-6">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Nome Completo *
                  </label>
                  <input
                    type="text"
                    data-testid="dp-emp-nome-input"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    required
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Data de Nascimento
                  </label>
                  <input
                    type="date"
                    value={dataNascimento}
                    onChange={(e) => setDataNascimento(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Matrícula (Empresa)
                  </label>
                  <input
                    type="text"
                    value={matricula}
                    onChange={(e) => setMatricula(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    RG
                  </label>
                  <input
                    type="text"
                    value={rg}
                    onChange={(e) => setRg(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    PIS / NIS / PASEP
                  </label>
                  <input
                    type="text"
                    value={pis}
                    onChange={(e) => setPis(e.target.value)}
                    placeholder="000.00000.00-0"
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    CTPS (Número / Série)
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={ctps}
                      onChange={(e) => setCtps(e.target.value)}
                      placeholder="Nº"
                      className="w-full px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                    />
                    <input
                      type="text"
                      value={ctpsSerie}
                      onChange={(e) => setCtpsSerie(e.target.value)}
                      placeholder="Série"
                      className="w-full px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Estado Civil / Sexo
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={sexo}
                      onChange={(e) => setSexo(e.target.value as 'M' | 'F' | 'O')}
                      className="w-full px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                    >
                      <option value="F">Fem.</option>
                      <option value="M">Masc.</option>
                      <option value="O">Outro</option>
                    </select>
                    <input
                      type="text"
                      value={estadoCivil}
                      onChange={(e) => setEstadoCivil(e.target.value)}
                      className="w-full px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Nome da Mãe
                  </label>
                  <input
                    type="text"
                    value={nomeMae}
                    onChange={(e) => setNomeMae(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    E-mail
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Telefone / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={telefone}
                    onChange={(e) => setTelefone(e.target.value)}
                    placeholder="(68) 99999-0000"
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <AddressFields value={address} onChange={setAddress} />
              </div>
            </div>
          )}

          {formStep === 'contrato' && (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Cargo *
                </label>
                <input
                  type="text"
                  data-testid="dp-emp-cargo-input"
                  value={cargo}
                  onChange={(e) => setCargo(e.target.value)}
                  required
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  CBO (Código Brasileiro de Ocupações)
                </label>
                <input
                  type="text"
                  list="dp-cbo-list"
                  data-testid="dp-emp-cbo-input"
                  value={cbo}
                  onChange={(e) => setCbo(e.target.value)}
                  placeholder="4110-10"
                  className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                />
                <datalist id="dp-cbo-list">
                  {COMMON_CBO_SUGGESTIONS.map((item) => (
                    <option key={item.codigo} value={`${item.codigo} — ${item.titulo}`} />
                  ))}
                </datalist>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Função / Setor
                </label>
                <input
                  type="text"
                  value={departamento}
                  onChange={(e) => setDepartamento(e.target.value)}
                  placeholder="Ex: Comercial"
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Tipo de Contrato *
                </label>
                <select
                  value={tipoContrato}
                  onChange={(e) => setTipoContrato(e.target.value as HrContractType)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                >
                  {Object.entries(HR_CONTRACT_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Data de Admissão *
                </label>
                <input
                  type="date"
                  value={dataAdmissao}
                  onChange={(e) => setDataAdmissao(e.target.value)}
                  required
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Salário Bruto (R$) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  data-testid="dp-emp-salario-input"
                  value={salario}
                  onChange={(e) => setSalario(e.target.value)}
                  required
                  className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                />
                {tipoContrato === 'clt' && Number(salario) > 0 && Number(salario) < DP_MINIMUM_WAGE && (
                  <p className="text-[10px] text-amber-600 mt-0.5">
                    Abaixo do mínimo nacional ({brl(DP_MINIMUM_WAGE)}).
                  </p>
                )}
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Situação
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as HrEmployeeStatus)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                >
                  {Object.entries(HR_EMPLOYEE_STATUS_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Categoria eSocial
                </label>
                <select
                  value={categoriaEsocial}
                  onChange={(e) => setCategoriaEsocial(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                >
                  {ESOCIAL_CATEGORIES.map((cat) => (
                    <option key={cat.codigo} value={cat.codigo}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Jornada de Trabalho
                </label>
                <input
                  type="text"
                  value={jornada}
                  onChange={(e) => setJornada(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Horas/Mês
                </label>
                <input
                  type="number"
                  min="40"
                  max="240"
                  value={cargaHorariaMensal}
                  onChange={(e) => setCargaHorariaMensal(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Sindicato / Convenção Coletiva
                </label>
                <input
                  type="text"
                  value={sindicato}
                  onChange={(e) => setSindicato(e.target.value)}
                  placeholder="Ex: Sindicato do Comércio"
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Estabelecimento / Filial
                </label>
                <input
                  type="text"
                  value={estabelecimento}
                  onChange={(e) => setEstabelecimento(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Lotação Tributária (S-1020)
                </label>
                <input
                  type="text"
                  value={lotacaoTributaria}
                  onChange={(e) => setLotacaoTributaria(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Escala de Trabalho
                </label>
                <select
                  value={escalaTrabalho}
                  onChange={(e) => setEscalaTrabalho(e.target.value as typeof escalaTrabalho)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                >
                  <option value="5x2">5x2 (Segunda a Sexta)</option>
                  <option value="6x1">6x1 (Comércio / Folga semanal)</option>
                  <option value="12x36">12x36 (Plantão)</option>
                  <option value="padrao">Padrão 44h</option>
                  <option value="parcial">Tempo Parcial</option>
                  <option value="intermitente">Intermitente</option>
                </select>
                <p className="mt-0.5 text-[10px] text-slate-500">Define o padrão para ponto e alertas de jornada.</p>
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  RAT (%) / FAP (Fator)
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    step="1"
                    min="1"
                    max="3"
                    value={ratAliquota}
                    onChange={(e) => setRatAliquota(e.target.value)}
                    placeholder="RAT 1-3%"
                    className="w-full px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0.5"
                    max="2"
                    value={fapFator}
                    onChange={(e) => setFapFator(e.target.value)}
                    placeholder="FAP 0.5-2"
                    className="w-full px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <p className="mt-0.5 text-[10px] text-slate-500">Usado no cálculo patronal (Presumido/Real).</p>
              </div>
              <div className="sm:col-span-4 flex items-center pt-3">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pcd}
                    onChange={(e) => setPcd(e.target.checked)}
                  />
                  <span>Colaborador PCD / Reabilitado (Cota Lei 8.213)</span>
                </label>
              </div>

              <div className="sm:col-span-6">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Adicional de Insalubridade (NR-15)
                </label>
                <select
                  value={insalubridadeGrau}
                  onChange={(e) =>
                    setInsalubridadeGrau(e.target.value as 'nenhum' | 'minimo' | 'medio' | 'maximo')
                  }
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                >
                  <option value="nenhum">Não se aplica</option>
                  <option value="minimo">Grau Mínimo (10% Salário Mínimo)</option>
                  <option value="medio">Grau Médio (20% Salário Mínimo)</option>
                  <option value="maximo">Grau Máximo (40% Salário Mínimo)</option>
                </select>
                <p className="mt-0.5 text-[10px] text-slate-500">Calculado automaticamente sobre o Salário Mínimo vigente.</p>
              </div>
              <div className="sm:col-span-6 flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={periculosidade}
                    onChange={(e) => setPericulosidade(e.target.checked)}
                  />
                  <span>Adicional de Periculosidade (30% sobre salário base — NR-16)</span>
                </label>
              </div>
            </div>
          )}

          {formStep === 'dependentes_banco' && (
            <div className="space-y-4">
              {/* Dependents */}
              <div className="space-y-2.5">
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Dependentes (Dedução IRRF e Salário-Família Automático)
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Dica: para filhos ou equiparados até 14 anos (ou inválidos), o Salário-Família é ativado automaticamente e deduzido na guia INSS/DCTFWeb.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={depNome}
                    onChange={(e) => setDepNome(e.target.value)}
                    placeholder="Nome do dependente"
                    aria-label="Nome do dependente"
                    className="sm:col-span-4 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    value={depCpf}
                    onChange={(e) => setDepCpf(e.target.value)}
                    placeholder="CPF (obrigatório eSocial)"
                    aria-label="CPF do dependente"
                    className="sm:col-span-2 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                  <input
                    type="date"
                    value={depNasc}
                    onChange={(e) => setDepNasc(e.target.value)}
                    aria-label="Data de nascimento do dependente"
                    className="sm:col-span-2 px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                  <select
                    value={depParentesco}
                    onChange={(e) => {
                      const next = e.target.value as HrDependent['parentesco'];
                      setDepParentesco(next);
                      setDepSf(next === 'filho' || next === 'tutelado');
                    }}
                    aria-label="Parentesco do dependente"
                    className="sm:col-span-2 px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  >
                    <option value="filho">Filho(a)</option>
                    <option value="conjuge">Cônjuge</option>
                    <option value="pais">Pai / Mãe</option>
                    <option value="tutelado">Tutelado</option>
                    <option value="outro">Outro</option>
                  </select>
                  <button
                    type="button"
                    data-testid="dp-add-dependent-btn"
                    onClick={handleAddDependent}
                    className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold hover:bg-slate-900 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Incluir
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={depIrrf} onChange={(e) => setDepIrrf(e.target.checked)} />
                    <span>Dependente IRRF</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={depSf}
                      disabled={depParentesco !== 'filho' && depParentesco !== 'tutelado'}
                      onChange={(e) => setDepSf(e.target.checked)}
                    />
                    <span>Salário-Família (≤14a ou inválido)</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={depInvalido} onChange={(e) => setDepInvalido(e.target.checked)} />
                    <span>Inválido (qualquer idade)</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={depCertidaoOk} onChange={(e) => setDepCertidaoOk(e.target.checked)} />
                    <span>Certidão OK</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={depVacinaOk} onChange={(e) => setDepVacinaOk(e.target.checked)} />
                    <span>Vacinação OK</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={depEscolarOk} onChange={(e) => setDepEscolarOk(e.target.checked)} />
                    <span>Escolaridade OK</span>
                  </label>
                </div>

                {/* Live Salário-Família 2026 Eligibility Preview */}
                {dependentesLista.length > 0 && (
                  <div
                    data-testid="dp-salario-familia-preview"
                    className={`rounded-lg border px-3 py-2 text-xs ${
                      liveSalarioFamiliaPreview.valorCalculado > 0
                        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                        : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300'
                    }`}
                  >
                    <div className="font-semibold">
                      Salário-Família (Tabela {liveSalarioFamiliaPreview.vigenciaId}):{' '}
                      {liveSalarioFamiliaPreview.cotasElegiveis} cota(s) elegível(is) ·{' '}
                      <span className="font-mono">
                        {brl(liveSalarioFamiliaPreview.valorCalculado)}
                      </span>{' '}
                      (Limite salarial: {brl(liveSalarioFamiliaPreview.limiteVigencia)} · Cota: {brl(liveSalarioFamiliaPreview.valorCotaIntegral)})
                    </div>
                    {liveSalarioFamiliaPreview.alertas.length > 0 && (
                      <div className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">
                        {liveSalarioFamiliaPreview.alertas[0]}
                      </div>
                    )}
                  </div>
                )}

                {dependentesLista.length > 0 && (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {dependentesLista.map((dep) => (
                      <div key={dep.id} className="px-3 py-2 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold">{dep.nome}</span>
                          <span className="text-slate-500">
                            {' '}
                            · {dep.parentesco} · Nasc. {formatDate(dep.dataNascimento)}
                            {dep.deducaoIrrf ? ' · IRRF' : ''}
                            {dep.salarioFamilia ? ' · Sal. Família' : ''}
                            {dep.invalido ? ' · Inválido' : ''}
                            {dep.salarioFamilia && (dep.certidaoNascimentoOk === false || dep.cadernetaVacinaOk === false || dep.comprovanteEscolarOk === false)
                              ? ' · Doc. pendente'
                              : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDependentesLista((prev) => prev.filter((item) => item.id !== dep.id))
                          }
                          aria-label={`Remover dependente ${dep.nome}`}
                          className="text-rose-600 hover:text-rose-700 p-1 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Benefits */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 text-xs font-semibold">
                    <input type="checkbox" checked={vt} onChange={(e) => setVt(e.target.checked)} />
                    <span>Vale-Transporte (6%)</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={vtValor}
                    onChange={(e) => setVtValor(e.target.value)}
                    placeholder="Valor mensal VT (opcional)"
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 text-xs font-semibold">
                    <input type="checkbox" checked={va} onChange={(e) => setVa(e.target.checked)} />
                    <span>Vale-Alimentação / Refeição</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={vaValor}
                    onChange={(e) => setVaValor(e.target.value)}
                    placeholder="Valor mensal VA/VR"
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={planoSaude}
                      onChange={(e) => setPlanoSaude(e.target.checked)}
                    />
                    <span>Plano de Saúde</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={planoSaudeDesc}
                    onChange={(e) => setPlanoSaudeDesc(e.target.value)}
                    placeholder="Desconto mensal (R$)"
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              {/* Bank details */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Banco
                  </label>
                  <input
                    type="text"
                    value={banco}
                    onChange={(e) => setBanco(e.target.value)}
                    placeholder="Ex: Banco do Brasil"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Agência
                  </label>
                  <input
                    type="text"
                    value={agencia}
                    onChange={(e) => setAgencia(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Conta
                  </label>
                  <input
                    type="text"
                    value={conta}
                    onChange={(e) => setConta(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Chave PIX
                  </label>
                  <input
                    type="text"
                    value={pixChave}
                    onChange={(e) => setPixChave(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Footer actions */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={queueEsocialOnSave}
                onChange={(e) => setQueueEsocialOnSave(e.target.checked)}
              />
              <span>
                Preparar evento eSocial automaticamente ({editingId ? 'S-2205' : 'S-2200'})
              </span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="dp-save-employee-btn"
                disabled={cpfConflict.hasSameCompanyDuplicate}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {editingId ? 'Salvar Alterações' : 'Salvar Admissão'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Contract Alteration Modal */}
      <Modal
        open={Boolean(alterEmp)}
        onClose={() => setAlterEmp(null)}
        title={`Alteração Contratual / Salarial — ${alterEmp?.nome || ''}`}
      >
        <form onSubmit={handleSaveContractAlteration} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Tipo de Movimentação
              </label>
              <select
                value={alterTipo}
                onChange={(e) => setAlterTipo(e.target.value as HrFunctionalEventType)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
              >
                <option value="reajuste_salarial">Reajuste Salarial / Dissídio</option>
                <option value="promocao">Promoção / Mudança de Cargo</option>
                <option value="alteracao_contratual">Alteração de Jornada / Contrato</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Data de Vigência
              </label>
              <input
                type="date"
                value={alterData}
                onChange={(e) => setAlterData(e.target.value)}
                required
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Novo Cargo
              </label>
              <input
                type="text"
                value={alterCargo}
                onChange={(e) => setAlterCargo(e.target.value)}
                required
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Novo Salário Base (R$)
              </label>
              <input
                type="number"
                step="0.01"
                value={alterSalario}
                onChange={(e) => setAlterSalario(e.target.value)}
                required
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Jornada de Trabalho
            </label>
            <input
              type="text"
              value={alterJornada}
              onChange={(e) => setAlterJornada(e.target.value)}
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Justificativa / Ato (CCT / Promoção)
            </label>
            <textarea
              rows={2}
              value={alterDesc}
              onChange={(e) => setAlterDesc(e.target.value)}
              placeholder="Ex: Reajuste anual conforme Convenção Coletiva 2026"
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAlterEmp(null)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
            >
              Registrar e Gerar S-2206
            </button>
          </div>
        </form>
      </Modal>

      {/* Functional History Modal */}
      <Modal
        open={Boolean(historyEmp)}
        onClose={() => setHistoryEmp(null)}
        title={`Histórico Funcional — ${historyEmp?.nome || ''}`}
        maxWidthClass="max-w-2xl"
      >
        {historyEmp && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div>
                <div className="text-[10px] text-slate-500">Empresa</div>
                <div className="font-semibold">{clientsById.get(historyEmp.cli)?.nome || '—'}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Matrícula / CPF</div>
                <div className="font-mono">{historyEmp.matricula || '—'} · {historyEmp.cpf}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Cargo / Salário</div>
                <div className="font-semibold">{historyEmp.cargo} · {brl(historyEmp.salario)}</div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <UserCheck className="h-4 w-4 text-teal-600" />
                Linha do Tempo Funcional
              </div>
              {(historyEmp.historicoFuncional || []).length === 0 ? (
                <p className="text-slate-500 py-3">
                  Admitido em {formatDate(historyEmp.dataAdmissao)}. Novas movimentações aparecerão aqui automaticamente.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {(historyEmp.historicoFuncional || []).map((ev) => (
                    <div key={ev.id} className="p-3 flex items-start justify-between gap-3">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {ev.descricao}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Por {ev.usuario}
                          {ev.protocoloEsocial ? ` · Protocolo eSocial: ${ev.protocoloEsocial}` : ''}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">
                        {formatDate(ev.data)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
