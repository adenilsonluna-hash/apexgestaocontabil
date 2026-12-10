import {
  HrActor,
  HrAttachment,
  HrContractType,
  HrEmployee,
  HrEmployeeStatus,
  HrMonthlyPayroll,
  HrNoticeType,
  HrRequest,
  HrRequestStatus,
  HrTerminationReason,
  StructuredAddress,
} from '../types/apex';
import { todayIso, uid } from './format';

export const HR_CONTRACT_LABELS: Record<HrContractType, string> = {
  clt: 'CLT (Prazo Indeterminado)',
  experiencia: 'Experiência (Art. 445 CLT)',
  prazo_determinado: 'Prazo Determinado',
  intermitente: 'Trabalho Intermitente',
  tempo_parcial: 'Tempo Parcial (Art. 58-A)',
  estagio: 'Estágio (Lei 11.788/08)',
  temporario: 'Temporário (Lei 6.019/74)',
  aprendiz: 'Jovem Aprendiz',
  pj: 'PJ / Prestador / Sócio',
};

export const HR_EMPLOYEE_STATUS_LABELS: Record<HrEmployeeStatus, string> = {
  em_admissao: 'Em admissão',
  ativo: 'Ativo',
  ferias: 'Em férias',
  afastado: 'Afastado',
  em_rescisao: 'Em rescisão',
  desligado: 'Desligado',
};

export const HR_REQUEST_STATUS_LABELS: Record<HrRequestStatus, string> = {
  pendente: 'Pendente',
  em_analise: 'Em análise',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

export const HR_TERMINATION_REASON_LABELS: Record<HrTerminationReason, string> = {
  sem_justa_causa: 'Dispensa sem justa causa',
  pedido_demissao: 'Pedido de demissão',
  acordo: 'Acordo mútuo (Art. 484-A CLT)',
  termino_contrato: 'Término normal de contrato a prazo',
  justa_causa: 'Dispensa por justa causa (Art. 482 CLT)',
  antecipada_empregador: 'Rescisão antecipada pelo empregador (Art. 479 CLT)',
  antecipada_empregado: 'Rescisão antecipada pelo empregado (Art. 480 CLT)',
  rescisao_antecipada_empregador: 'Rescisão antecipada pelo empregador (Art. 479 CLT)',
  rescisao_antecipada_empregado: 'Rescisão antecipada pelo empregado (Art. 480 CLT)',
  rescisao_indireta: 'Rescisão indireta (Art. 483 CLT)',
  morte_empregado: 'Falecimento do empregado',
  culpa_reciproca: 'Culpa recíproca (Art. 484 CLT)',
};

export const HR_NOTICE_LABELS: Record<HrNoticeType, string> = {
  trabalhado: 'Aviso prévio trabalhado',
  indenizado: 'Aviso prévio indenizado',
  dispensado: 'Dispensado / Não se aplica',
};

export const HR_ATTACHMENT_CATEGORIES = [
  'Holerite',
  'Informe de Rendimentos',
  'Contrato',
  'FGTS',
  'RG / CPF',
  'CTPS',
  'ASO Admissional / Exames',
  'Comprovante de Endereço',
  'Certidão / Dependentes',
  'Férias / Recibo',
  'Carta de Demissão / Aviso',
  'Termo de Rescisão (TRCT)',
  'Guias / eSocial',
  'Outros documentos',
];

export const HR_QUICK_DOC_TYPES = [
  'Holerite',
  'Informe de Rendimentos',
  'Contrato',
  'FGTS',
  'RG / CPF',
  'Outros documentos',
];

export interface HrAttachmentCategoryGroup {
  categoria: string;
  items: HrAttachment[];
}

export const groupAttachmentsByCategory = (
  attachments: HrAttachment[],
  preferredOrder: readonly string[] = HR_ATTACHMENT_CATEGORIES,
): HrAttachmentCategoryGroup[] => {
  if (!attachments.length) return [];

  const buckets = new Map<string, HrAttachment[]>();
  for (const att of attachments) {
    const key = att.categoria?.trim() || 'Outros documentos';
    const existing = buckets.get(key);
    if (existing) {
      existing.push(att);
    } else {
      buckets.set(key, [att]);
    }
  }

  const orderIndex = new Map<string, number>();
  preferredOrder.forEach((cat, idx) => {
    orderIndex.set(cat, idx);
  });

  const sortedKeys = Array.from(buckets.keys()).sort((a, b) => {
    const idxA = orderIndex.get(a);
    const idxB = orderIndex.get(b);
    if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
    if (idxA !== undefined) return -1;
    if (idxB !== undefined) return 1;
    return a.localeCompare(b, 'pt-BR');
  });

  return sortedKeys.map((categoria) => ({
    categoria,
    items: [...(buckets.get(categoria) || [])].sort((a, b) => {
      const dateDiff = (b.data || '').localeCompare(a.data || '');
      if (dateDiff !== 0) return dateDiff;
      return (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
    }),
  }));
};

export const HR_PAYROLL_TYPES = [
  'Folha Mensal Regular',
  'Adiantamento Salarial',
  '13º Salário — 1ª Parcela',
  '13º Salário — 2ª Parcela',
  'Folha de Férias',
  'Pró-Labore / Sócios',
  'Resumo INSS / FGTS / eSocial',
  'Outra Folha',
];

export interface AdmissionInput {
  cli: string;
  nome: string;
  cpf: string;
  rg?: string;
  pis?: string;
  ctps?: string;
  dataNascimento?: string;
  email?: string;
  telefone?: string;
  endereco?: string;
  enderecoDetalhado?: StructuredAddress;
  cargo: string;
  departamento?: string;
  tipoContrato: HrContractType;
  dataAdmissao: string;
  salario: number;
  jornada?: string;
  bancoDados?: string;
  dependentes?: number;
  valeTransporte?: boolean;
  valeAlimentacao?: boolean;
  observacoes?: string;
  documentos: HrAttachment[];
  ator: HrActor;
  solicitanteNome?: string;
  ativarImediatamente?: boolean;
  today?: string;
}

export const createAdmissionRecord = (
  input: AdmissionInput,
): { employee: HrEmployee; request: HrRequest } => {
  const refDate = input.today || todayIso();
  const employeeId = uid();
  const immediate = Boolean(input.ativarImediatamente && input.ator === 'escritorio');
  const docs = input.documentos.map((d) => ({ ...d }));

  const employee: HrEmployee = {
    id: employeeId,
    cli: input.cli,
    nome: input.nome.trim(),
    cpf: input.cpf.trim(),
    rg: input.rg?.trim() || undefined,
    pis: input.pis?.trim() || undefined,
    ctps: input.ctps?.trim() || undefined,
    dataNascimento: input.dataNascimento || undefined,
    email: input.email?.trim() || undefined,
    telefone: input.telefone?.trim() || undefined,
    endereco: input.endereco?.trim() || undefined,
    ...(input.enderecoDetalhado ? { enderecoDetalhado: { ...input.enderecoDetalhado } } : {}),
    cargo: input.cargo.trim(),
    departamento: input.departamento?.trim() || undefined,
    tipoContrato: input.tipoContrato,
    dataAdmissao: input.dataAdmissao,
    salario: Number(input.salario) || 0,
    jornada: input.jornada?.trim() || undefined,
    bancoDados: input.bancoDados?.trim() || undefined,
    dependentes: input.dependentes ?? 0,
    valeTransporte: Boolean(input.valeTransporte),
    valeAlimentacao: Boolean(input.valeAlimentacao),
    status: immediate ? 'ativo' : 'em_admissao',
    observacoes: input.observacoes?.trim() || undefined,
    documentos: docs,
    origem: input.ator,
    criadoEm: refDate,
    atualizadoEm: refDate,
  };

  const request: HrRequest = {
    id: uid(),
    tipo: 'admissao',
    cli: input.cli,
    employeeId,
    funcionarioNome: employee.nome,
    funcionarioCpf: employee.cpf,
    cargo: employee.cargo,
    salario: employee.salario,
    dataPrevista: input.dataAdmissao,
    observacoes: input.observacoes?.trim() || undefined,
    anexos: docs.map((d) => ({ ...d })),
    status: immediate ? 'concluido' : 'pendente',
    solicitadoPor: input.ator,
    solicitanteNome: input.solicitanteNome?.trim() || undefined,
    criadoEm: refDate,
    atualizadoEm: refDate,
    ...(immediate
      ? {
          responsavelEscritorio: input.solicitanteNome?.trim() || 'Escritório',
          retornoEscritorio: 'Admissão registrada e efetivada diretamente pelo escritório.',
        }
      : {}),
  };

  return { employee, request };
};

export interface TerminationInput {
  cli: string;
  employeeId?: string;
  funcionarioNome: string;
  funcionarioCpf?: string;
  cargo?: string;
  dataPrevista: string;
  motivoRescisao: HrTerminationReason;
  avisoPrevio: HrNoticeType;
  observacoes?: string;
  anexos: HrAttachment[];
  ator: HrActor;
  solicitanteNome?: string;
  today?: string;
}

export const createTerminationRequest = (
  employees: HrEmployee[],
  input: TerminationInput,
): { employees: HrEmployee[]; request: HrRequest } => {
  const refDate = input.today || todayIso();
  const targetEmployee = input.employeeId
    ? employees.find((e) => e.id === input.employeeId)
    : undefined;

  const request: HrRequest = {
    id: uid(),
    tipo: 'rescisao',
    cli: input.cli,
    employeeId: targetEmployee?.id || input.employeeId,
    funcionarioNome: (targetEmployee?.nome || input.funcionarioNome).trim(),
    funcionarioCpf: (targetEmployee?.cpf || input.funcionarioCpf || '').trim() || undefined,
    cargo: (targetEmployee?.cargo || input.cargo || '').trim() || undefined,
    salario: targetEmployee?.salario,
    dataPrevista: input.dataPrevista,
    motivoRescisao: input.motivoRescisao,
    avisoPrevio: input.avisoPrevio,
    observacoes: input.observacoes?.trim() || undefined,
    anexos: input.anexos.map((a) => ({ ...a })),
    status: 'pendente',
    solicitadoPor: input.ator,
    solicitanteNome: input.solicitanteNome?.trim() || undefined,
    criadoEm: refDate,
    atualizadoEm: refDate,
  };

  const nextEmployees = employees.map((emp) =>
    targetEmployee && emp.id === targetEmployee.id
      ? {
          ...emp,
          status: 'em_rescisao' as const,
          dataDesligamento: input.dataPrevista,
          documentos: [...emp.documentos, ...input.anexos.map((a) => ({ ...a }))],
          atualizadoEm: refDate,
        }
      : emp,
  );

  return { employees: nextEmployees, request };
};

export interface TransitionHrRequestParams {
  requestId: string;
  status: HrRequestStatus;
  retornoEscritorio?: string;
  responsavelEscritorio?: string;
  novosAnexos?: HrAttachment[];
  today?: string;
}

export const transitionHrRequest = (
  employees: HrEmployee[],
  requests: HrRequest[],
  params: TransitionHrRequestParams,
): { employees: HrEmployee[]; requests: HrRequest[] } => {
  const refDate = params.today || todayIso();
  const targetReq = requests.find((r) => r.id === params.requestId);
  if (!targetReq) return { employees, requests };

  const appended = (params.novosAnexos || []).map((a) => ({ ...a }));

  const nextRequests = requests.map((req) =>
    req.id === params.requestId
      ? {
          ...req,
          status: params.status,
          retornoEscritorio:
            params.retornoEscritorio !== undefined
              ? params.retornoEscritorio.trim() || undefined
              : req.retornoEscritorio,
          responsavelEscritorio:
            params.responsavelEscritorio?.trim() || req.responsavelEscritorio,
          anexos: [...req.anexos, ...appended],
          atualizadoEm: refDate,
        }
      : req,
  );

  const nextEmployees = employees.map((emp) => {
    if (!targetReq.employeeId || emp.id !== targetReq.employeeId) return emp;

    let nextStatus: HrEmployeeStatus = emp.status;
    let nextDismissal = emp.dataDesligamento;

    if (targetReq.tipo === 'admissao') {
      if (params.status === 'concluido') nextStatus = 'ativo';
      else if (params.status === 'cancelado' && emp.status === 'em_admissao') nextStatus = 'desligado';
      else if (params.status === 'pendente' || params.status === 'em_analise') nextStatus = 'em_admissao';
    } else if (targetReq.tipo === 'rescisao') {
      if (params.status === 'concluido') {
        nextStatus = 'desligado';
        nextDismissal = targetReq.dataPrevista;
      } else if (params.status === 'cancelado' && emp.status === 'em_rescisao') {
        nextStatus = 'ativo';
        nextDismissal = undefined;
      } else if (params.status === 'pendente' || params.status === 'em_analise') {
        nextStatus = 'em_rescisao';
      }
    }

    return {
      ...emp,
      status: nextStatus,
      dataDesligamento: nextDismissal,
      documentos: appended.length ? [...emp.documentos, ...appended] : emp.documentos,
      atualizadoEm: refDate,
    };
  });

  return { employees: nextEmployees, requests: nextRequests };
};

export interface HrDashboardStats {
  totalEmployees: number;
  activeCount: number;
  onboardingCount: number;
  terminatingCount: number;
  pendingRequestsCount: number;
  inReviewCount: number;
  openRequestsCount: number;
  completedRequestsCount: number;
  payrollsCount: number;
}

export const filterMonthlyPayrolls = (
  payrolls: HrMonthlyPayroll[],
  options: {
    clientId?: string;
    competencia?: string;
    portalOnly?: boolean;
  } = {},
): HrMonthlyPayroll[] =>
  payrolls
    .filter((p) => {
      if (options.clientId && p.cli !== options.clientId) return false;
      if (options.competencia && p.competencia !== options.competencia) return false;
      if (options.portalOnly && p.vis === false) return false;
      return true;
    })
    .sort((a, b) => {
      const compDiff = b.competencia.localeCompare(a.competencia);
      if (compDiff !== 0) return compDiff;
      return b.data.localeCompare(a.data);
    });

export const getHrDashboardStats = (
  employees: HrEmployee[],
  requests: HrRequest[],
  clientId?: string,
  payrolls: HrMonthlyPayroll[] = [],
  portalOnly = false,
): HrDashboardStats => {
  const scopedEmps = clientId ? employees.filter((e) => e.cli === clientId) : employees;
  const scopedReqs = clientId ? requests.filter((r) => r.cli === clientId) : requests;
  const scopedPayrolls = filterMonthlyPayrolls(payrolls, { clientId, portalOnly });

  const activeCount = scopedEmps.filter((e) => e.status === 'ativo').length;
  const onboardingCount = scopedEmps.filter((e) => e.status === 'em_admissao').length;
  const terminatingCount = scopedEmps.filter((e) => e.status === 'em_rescisao').length;

  const pendingRequestsCount = scopedReqs.filter((r) => r.status === 'pendente').length;
  const inReviewCount = scopedReqs.filter((r) => r.status === 'em_analise').length;
  const completedRequestsCount = scopedReqs.filter((r) => r.status === 'concluido').length;

  return {
    totalEmployees: scopedEmps.length,
    activeCount,
    onboardingCount,
    terminatingCount,
    pendingRequestsCount,
    inReviewCount,
    openRequestsCount: pendingRequestsCount + inReviewCount,
    completedRequestsCount,
    payrollsCount: scopedPayrolls.length,
  };
};

