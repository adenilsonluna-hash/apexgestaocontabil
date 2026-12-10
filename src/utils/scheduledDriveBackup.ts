import {
  AppState,
  LocalUser,
  ScheduledBackupConfig,
  ScheduledBackupExecutionLog,
  ScheduledBackupFormat,
  ScheduledBackupFrequency,
  ScheduledCsvScope,
} from '../types/apex';
import { getClientName, getEntryPaidAmount, getEntryRemainingAmount } from './finance';
import { formatDate } from './format';
import {
  buildDriveCsvBackupFilename,
  buildDriveStateBackupFilename,
} from './googleDriveHelpers';
import { TAX_REGIME_SHORT_LABELS } from './regimeObligations';
import { formatCsvContent } from './reports';
import { buildBackupJson } from './storage';

export const SCHEDULED_BACKUP_FREQUENCY_LABELS: Record<ScheduledBackupFrequency, string> = {
  diario: 'Diário',
  semanal: 'Semanal',
  mensal: 'Mensal',
};

export const SCHEDULED_BACKUP_FORMAT_LABELS: Record<ScheduledBackupFormat, string> = {
  json: 'JSON Completo (Restaurável)',
  csv: 'CSV Contábil & Gerencial (Excel/Sheets)',
  ambos: 'JSON Completo + Planilhas CSV',
};

export const SCHEDULED_CSV_SCOPE_LABELS: Record<ScheduledCsvScope, string> = {
  todos_contabeis: 'Pacote Contábil Completo (6 planilhas CSV)',
  lancamentos_contabeis: 'Lançamentos Contábeis + Plano de Contas',
  financeiro: 'Financeiro (Contas a Receber e Contas a Pagar)',
  fiscal: 'Fiscal (Notas Fiscais XML)',
  clientes: 'Clientes',
  pessoal: 'Departamento Pessoal (Colaboradores)',
};

export const WEEKDAY_LABELS: Array<{ value: number; label: string; short: string }> = [
  { value: 1, label: 'Segunda-feira', short: 'Seg' },
  { value: 2, label: 'Terça-feira', short: 'Ter' },
  { value: 3, label: 'Quarta-feira', short: 'Qua' },
  { value: 4, label: 'Quinta-feira', short: 'Qui' },
  { value: 5, label: 'Sexta-feira', short: 'Sex' },
  { value: 6, label: 'Sábado', short: 'Sáb' },
  { value: 0, label: 'Domingo', short: 'Dom' },
];

export const DEFAULT_SCHEDULED_BACKUP_CONFIG: ScheduledBackupConfig = {
  enabled: true,
  autoSyncOnChange: true,
  frequency: 'diario',
  timeOfDay: '18:00',
  dayOfWeek: 5,
  dayOfMonth: 1,
  format: 'ambos',
  csvScope: 'todos_contabeis',
  targetMode: 'apex_folder',
  history: [],
};

export const parseTimeOfDay = (raw?: string): { hour: number; minute: number; normalized: string } => {
  const match = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    return { hour: 18, minute: 0, normalized: '18:00' };
  }
  const hour = Math.max(0, Math.min(23, Number(match[1])));
  const minute = Math.max(0, Math.min(59, Number(match[2])));
  return {
    hour,
    minute,
    normalized: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
};

export const normalizeScheduledBackupConfig = (
  raw?: Partial<ScheduledBackupConfig> | null,
): ScheduledBackupConfig => {
  const base = DEFAULT_SCHEDULED_BACKUP_CONFIG;
  if (!raw || typeof raw !== 'object') {
    return { ...base, history: [] };
  }

  const frequency: ScheduledBackupFrequency =
    raw.frequency === 'semanal' || raw.frequency === 'mensal' ? raw.frequency : 'diario';
  const format: ScheduledBackupFormat =
    raw.format === 'json' || raw.format === 'csv' || raw.format === 'ambos'
      ? raw.format
      : 'ambos';
  const csvScope: ScheduledCsvScope =
    raw.csvScope === 'lancamentos_contabeis' ||
    raw.csvScope === 'financeiro' ||
    raw.csvScope === 'fiscal' ||
    raw.csvScope === 'clientes' ||
    raw.csvScope === 'pessoal'
      ? raw.csvScope
      : 'todos_contabeis';
  const targetMode: ScheduledBackupConfig['targetMode'] =
    raw.targetMode === 'root' || raw.targetMode === 'custom_folder'
      ? raw.targetMode
      : 'apex_folder';

  const dayOfWeek =
    typeof raw.dayOfWeek === 'number' && raw.dayOfWeek >= 0 && raw.dayOfWeek <= 6
      ? Math.floor(raw.dayOfWeek)
      : base.dayOfWeek;
  const dayOfMonth =
    typeof raw.dayOfMonth === 'number' && Number.isFinite(raw.dayOfMonth)
      ? Math.max(1, Math.min(28, Math.floor(raw.dayOfMonth)))
      : base.dayOfMonth;

  const { normalized } = parseTimeOfDay(raw.timeOfDay);

  const history = Array.isArray(raw.history) ? raw.history.slice(0, 15) : [];

  return {
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : base.enabled,
    autoSyncOnChange:
      raw.autoSyncOnChange !== undefined ? Boolean(raw.autoSyncOnChange) : true,
    frequency,
    timeOfDay: normalized,
    dayOfWeek,
    dayOfMonth,
    format,
    csvScope,
    targetMode,
    ...(raw.customFolderId ? { customFolderId: raw.customFolderId } : {}),
    ...(raw.customFolderName ? { customFolderName: raw.customFolderName } : {}),
    ...(raw.lastRunAtIso ? { lastRunAtIso: raw.lastRunAtIso } : {}),
    ...(raw.lastRunStatus ? { lastRunStatus: raw.lastRunStatus } : {}),
    ...(raw.lastRunSummary ? { lastRunSummary: raw.lastRunSummary } : {}),
    ...(raw.nextRunAtIso ? { nextRunAtIso: raw.nextRunAtIso } : {}),
    ...(raw.lastAutoSyncAtIso ? { lastAutoSyncAtIso: raw.lastAutoSyncAtIso } : {}),
    ...(raw.lastAutoSyncFileId ? { lastAutoSyncFileId: raw.lastAutoSyncFileId } : {}),
    ...(raw.lastAutoSyncFileName ? { lastAutoSyncFileName: raw.lastAutoSyncFileName } : {}),
    ...(raw.lastAutoSyncWebViewLink ? { lastAutoSyncWebViewLink: raw.lastAutoSyncWebViewLink } : {}),
    history,
  };
};

export const computeNextScheduledRunDate = (
  config: ScheduledBackupConfig,
  refDate: Date = new Date(),
): Date => {
  const { hour, minute } = parseTimeOfDay(config.timeOfDay);
  const lastRunMs = config.lastRunAtIso ? new Date(config.lastRunAtIso).getTime() : NaN;
  const floorMs = Number.isFinite(lastRunMs)
    ? Math.max(refDate.getTime(), lastRunMs + 60_000)
    : refDate.getTime();

  if (config.frequency === 'diario') {
    const candidate = new Date(
      refDate.getFullYear(),
      refDate.getMonth(),
      refDate.getDate(),
      hour,
      minute,
      0,
      0,
    );
    while (candidate.getTime() <= floorMs) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate;
  }

  if (config.frequency === 'semanal') {
    const targetWeekday = config.dayOfWeek ?? 5;
    const candidate = new Date(
      refDate.getFullYear(),
      refDate.getMonth(),
      refDate.getDate(),
      hour,
      minute,
      0,
      0,
    );
    const diff = (targetWeekday - candidate.getDay() + 7) % 7;
    candidate.setDate(candidate.getDate() + diff);
    while (candidate.getTime() <= floorMs) {
      candidate.setDate(candidate.getDate() + 7);
    }
    return candidate;
  }

  // Mensal (clamped 1..28 for predictable calendar runs every month)
  const targetDay = Math.max(1, Math.min(28, config.dayOfMonth ?? 1));
  let monthOffset = 0;
  let candidate = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    targetDay,
    hour,
    minute,
    0,
    0,
  );
  while (candidate.getTime() <= floorMs && monthOffset < 24) {
    monthOffset += 1;
    candidate = new Date(
      refDate.getFullYear(),
      refDate.getMonth() + monthOffset,
      targetDay,
      hour,
      minute,
      0,
      0,
    );
  }
  return candidate;
};

export const computeNextScheduledRunIso = (
  config: ScheduledBackupConfig,
  refDate: Date = new Date(),
): string => computeNextScheduledRunDate(config, refDate).toISOString();

export const isScheduledBackupDue = (
  config: ScheduledBackupConfig | undefined,
  now: Date = new Date(),
): boolean => {
  if (!config?.enabled) return false;
  if (!config.nextRunAtIso) return false;
  const nextMs = new Date(config.nextRunAtIso).getTime();
  if (!Number.isFinite(nextMs)) return false;
  if (now.getTime() < nextMs) return false;

  if (config.lastRunAtIso && config.lastRunStatus === 'sucesso') {
    const lastMs = new Date(config.lastRunAtIso).getTime();
    if (Number.isFinite(lastMs) && lastMs >= nextMs) {
      return false;
    }
  }
  return true;
};

export interface ExportFilePayload {
  filename: string;
  content: string;
  mimeType: string;
  format: 'json' | 'csv';
  label: string;
  sizeBytes: number;
}

const calcUtf8Size = (text: string): number =>
  typeof Blob !== 'undefined'
    ? new Blob([text], { type: 'text/plain;charset=utf-8' }).size
    : Buffer.byteLength(text, 'utf8');

export const buildAccountingCsvExports = (
  state: AppState,
  scope: ScheduledCsvScope,
  now: Date = new Date(),
): ExportFilePayload[] => {
  const files: ExportFilePayload[] = [];

  const pushCsv = (slug: string, label: string, headers: string[], rows: Array<Array<string | number>>) => {
    const content = formatCsvContent(headers, rows);
    files.push({
      filename: buildDriveCsvBackupFilename(slug, now),
      content,
      mimeType: 'text/csv',
      format: 'csv',
      label,
      sizeBytes: calcUtf8Size(content),
    });
  };

  const includeLancamentos = scope === 'todos_contabeis' || scope === 'lancamentos_contabeis';
  const includePlano = scope === 'todos_contabeis' || scope === 'lancamentos_contabeis';
  const includeFinanceiro = scope === 'todos_contabeis' || scope === 'financeiro';
  const includeFiscal = scope === 'todos_contabeis' || scope === 'fiscal';
  const includeClientes = scope === 'todos_contabeis' || scope === 'clientes';
  const includePessoal = scope === 'todos_contabeis' || scope === 'pessoal';

  if (includeLancamentos) {
    const rows: Array<Array<string | number>> = [];
    for (const je of state.journalEntries || []) {
      const clientName = getClientName(state.c, je.cli);
      for (const line of je.lines || []) {
        rows.push([
          je.numero || je.id,
          je.data,
          clientName,
          je.historico,
          je.origem || 'manual',
          line.accountCode,
          line.accountName,
          line.tipo,
          Number(line.valor || 0).toFixed(2).replace('.', ','),
          je.documentoRef || '',
        ]);
      }
    }
    pushCsv(
      'contabil-lancamentos',
      'Lançamentos Contábeis (Partidas Dobradas)',
      [
        'Número',
        'Data',
        'Empresa',
        'Histórico',
        'Origem',
        'Código Conta',
        'Nome Conta',
        'Natureza (D/C)',
        'Valor (R$)',
        'Documento Ref.',
      ],
      rows,
    );
  }

  if (includePlano) {
    const rows = (state.chartAccounts || []).map((acc) => [
      acc.cli === '__default__' ? 'Padrão Geral' : getClientName(state.c, acc.cli),
      acc.codigo,
      acc.nome,
      acc.grupo,
      acc.natureza,
      acc.analitica ? 'Analítica' : 'Sintética',
      acc.ativo !== false ? 'Ativa' : 'Inativa',
    ]);
    pushCsv(
      'contabil-plano-contas',
      'Plano de Contas Contábil',
      ['Empresa', 'Código', 'Conta', 'Grupo', 'Natureza', 'Tipo', 'Status'],
      rows,
    );
  }

  if (includeFinanceiro) {
    const rows = (state.l || []).map((entry) => {
      const pago = getEntryPaidAmount(entry);
      const saldo = getEntryRemainingAmount(entry);
      const contraparte =
        entry.tipo === 'r'
          ? entry.avulsoPagador?.nome || getClientName(state.c, entry.cli)
          : entry.forn || 'Fornecedor';
      return [
        entry.tipo === 'r' ? 'Contas a Receber' : 'Contas a Pagar',
        contraparte,
        entry.desc,
        entry.venc,
        Number(entry.valor || 0).toFixed(2).replace('.', ','),
        pago.toFixed(2).replace('.', ','),
        saldo.toFixed(2).replace('.', ','),
        entry.pago || '',
        entry.forma || '',
        saldo <= 0 ? 'Quitado' : entry.pago ? 'Parcial' : 'Em aberto',
      ];
    });
    pushCsv(
      'financeiro-lancamentos',
      'Financeiro (Contas a Receber e Contas a Pagar)',
      [
        'Tipo',
        'Empresa / Fornecedor',
        'Descrição',
        'Vencimento',
        'Valor Original (R$)',
        'Valor Pago (R$)',
        'Saldo Aberto (R$)',
        'Data Pagamento',
        'Forma',
        'Situação',
      ],
      rows,
    );
  }

  if (includeFiscal) {
    const rows = (state.fiscalInvoices || []).map((nf) => [
      getClientName(state.c, nf.cli),
      nf.modeloXml,
      nf.direcao,
      nf.numero,
      nf.dataEmissao,
      nf.competencia,
      nf.emitenteNome,
      nf.destinatarioNome,
      nf.cfop || '',
      Number(nf.valorTotal || 0).toFixed(2).replace('.', ','),
      Number(nf.vICMS || 0).toFixed(2).replace('.', ','),
      Number(nf.vPIS || 0).toFixed(2).replace('.', ','),
      Number(nf.vCOFINS || 0).toFixed(2).replace('.', ','),
      Number(nf.vISS || 0).toFixed(2).replace('.', ','),
      Number(nf.vIR || 0).toFixed(2).replace('.', ','),
      Number(nf.vCSLL || 0).toFixed(2).replace('.', ','),
      Number(nf.vINSS || 0).toFixed(2).replace('.', ','),
      nf.chaveAcesso || '',
    ]);
    pushCsv(
      'fiscal-notas-xml',
      'Fiscal (Notas Fiscais XML e Tributos)',
      [
        'Empresa',
        'Modelo',
        'Direção',
        'Número',
        'Data Emissão',
        'Competência',
        'Emitente',
        'Destinatário',
        'CFOP',
        'Valor Total (R$)',
        'ICMS (R$)',
        'PIS (R$)',
        'COFINS (R$)',
        'ISS (R$)',
        'IRPJ (R$)',
        'CSLL (R$)',
        'INSS (R$)',
        'Chave Acesso',
      ],
      rows,
    );
  }

  if (includeClientes) {
    const rows = (state.c || []).map((client) => [
      client.codigo || '',
      client.nome,
      client.doc || '',
      TAX_REGIME_SHORT_LABELS[client.regime || 'simples_nacional'],
      client.cnae || '',
      client.st === 'inativo' ? 'Inativo' : client.st === 'em_implantacao' ? 'Em implantação' : 'Ativo',
      client.email || '',
      client.tel || '',
      client.enderecoDetalhado?.cep || '',
      client.end || '',
      client.driveFolder?.folderName || '',
    ]);
    pushCsv(
      'clientes',
      'Clientes',
      [
        'Código',
        'Nome / Razão Social',
        'CNPJ / CPF',
        'Regime Tributário',
        'CNAE',
        'Situação',
        'E-mail',
        'Telefone',
        'CEP',
        'Endereço Completo',
        'Pasta Google Drive',
      ],
      rows,
    );
  }

  if (includePessoal) {
    const rows = (state.hrEmployees || []).map((emp) => [
      getClientName(state.c, emp.cli),
      emp.nome,
      emp.cpf,
      emp.cargo,
      emp.tipoContrato.toUpperCase(),
      emp.dataAdmissao,
      Number(emp.salario || 0).toFixed(2).replace('.', ','),
      emp.status,
    ]);
    pushCsv(
      'departamento-pessoal',
      'Departamento Pessoal (Colaboradores)',
      ['Empresa', 'Colaborador', 'CPF', 'Cargo', 'Tipo Contrato', 'Admissão', 'Salário (R$)', 'Situação'],
      rows,
    );
  }

  return files;
};

export const buildScheduledBackupFilesPayload = (
  state: AppState,
  authUsers: LocalUser[],
  config: Pick<ScheduledBackupConfig, 'format' | 'csvScope'>,
  now: Date = new Date(),
): ExportFilePayload[] => {
  const files: ExportFilePayload[] = [];
  if (config.format === 'json' || config.format === 'ambos') {
    const jsonContent = buildBackupJson(state, authUsers);
    files.push({
      filename: buildDriveStateBackupFilename(now),
      content: jsonContent,
      mimeType: 'application/json',
      format: 'json',
      label: 'Backup Completo de Estado (JSON)',
      sizeBytes: calcUtf8Size(jsonContent),
    });
  }
  if (config.format === 'csv' || config.format === 'ambos') {
    files.push(...buildAccountingCsvExports(state, config.csvScope, now));
  }
  return files;
};

export const appendScheduledExecutionHistory = (
  config: ScheduledBackupConfig,
  log: ScheduledBackupExecutionLog,
  refDate: Date = new Date(),
): ScheduledBackupConfig => {
  const updatedBase: ScheduledBackupConfig = {
    ...config,
    lastRunAtIso: log.executedAtIso,
    lastRunStatus: log.status,
    lastRunSummary: log.message,
    history: [log, ...(config.history || [])].slice(0, 15),
  };
  return {
    ...updatedBase,
    nextRunAtIso: config.enabled
      ? computeNextScheduledRunIso(updatedBase, refDate)
      : undefined,
  };
};

export const formatIsoDateTimePtBr = (iso?: string): string => {
  if (!iso) return 'Não agendado';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = formatDate(
    `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`,
  );
  return `${datePart} às ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
};
