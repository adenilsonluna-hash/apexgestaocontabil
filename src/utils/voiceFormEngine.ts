import type { Client, HrEmployee } from '../types/apex';
import type {
  VoiceAppliedResult,
  VoiceEntityRecord,
  VoiceFieldOption,
  VoiceFieldPatch,
  VoiceFieldSchema,
  VoiceFormContext,
  VoiceMissingField,
} from '../types/voiceForm';
import { formatBrPhone, formatCpfOrCnpj, onlyDigits } from './brDocuments';

export const normalizeSearchText = (val?: string | null): string =>
  String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const PT_MONTHS: Record<string, number> = {
  janeiro: 1,
  jan: 1,
  fevereiro: 2,
  fev: 2,
  marco: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  maio: 5,
  mai: 5,
  junho: 6,
  jun: 6,
  julho: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  setembro: 9,
  set: 9,
  outubro: 10,
  out: 10,
  novembro: 11,
  nov: 11,
  dezembro: 12,
  dez: 12,
};

const PT_NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
  cem: 100,
  cento: 100,
  duzentos: 200,
  duzentas: 200,
  trezentos: 300,
  trezentas: 300,
  quatrocentos: 400,
  quatrocentas: 400,
  quinhentos: 500,
  quinhentas: 500,
  seiscentos: 600,
  seiscentas: 600,
  setecentos: 700,
  setecentas: 700,
  oitocentos: 800,
  oitocentas: 800,
  novecentos: 900,
  novecentas: 900,
};

const parsePortugueseWordsToNumber = (text: string): number | null => {
  const norm = normalizeSearchText(text)
    .replace(/\b(reais|real|r)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return null;

  const tokens = norm.split(' ').filter((t) => t && t !== 'e' && t !== 'de');
  if (!tokens.length) return null;

  let total = 0;
  let current = 0;
  let matchedAny = false;

  for (const token of tokens) {
    if (token === 'mil') {
      current = current === 0 ? 1000 : current * 1000;
      total += current;
      current = 0;
      matchedAny = true;
      continue;
    }
    if (token === 'milhao' || token === 'milhoes') {
      current = current === 0 ? 1_000_000 : current * 1_000_000;
      total += current;
      current = 0;
      matchedAny = true;
      continue;
    }
    if (token in PT_NUMBER_WORDS) {
      current += PT_NUMBER_WORDS[token];
      matchedAny = true;
      continue;
    }
    if (/^\d+$/.test(token)) {
      current += Number(token);
      matchedAny = true;
      continue;
    }
    return null;
  }

  return matchedAny ? total + current : null;
};

/**
 * Normalizes spoken or formatted monetary/numeric strings into a clean dot-decimal string (e.g. "2500.00").
 */
export const normalizeSpokenCurrency = (raw: unknown): string | null => {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw.toFixed(2);
  }
  const str = String(raw ?? '').trim();
  if (!str) return null;

  // Handle explicit numeric formats first (e.g. "R$ 2.500,50", "2500", "2500.00", "2.500")
  const cleanedNumeric = str
    .replace(/^r\$\s*/i, '')
    .replace(/\s*reais?$/i, '')
    .trim();

  if (/^-?[\d.,]+$/.test(cleanedNumeric)) {
    let normalized = cleanedNumeric;
    if (normalized.includes(',') && normalized.includes('.')) {
      // Brazilian format: 1.234,56
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else if (normalized.includes(',')) {
      normalized = normalized.replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(normalized)) {
      // Thousands dot only: 2.500
      normalized = normalized.replace(/\./g, '');
    }
    const parsed = Number(normalized);
    if (Number.isFinite(parsed)) {
      return parsed.toFixed(2);
    }
  }

  // Handle "2 mil e 500", "dois mil e quinhentos reais", "trezentos e cinquenta reais e cinquenta centavos"
  const lower = normalizeSearchText(str);
  const centavosSplit = lower.split(/\bcentavos?\b/);
  if (centavosSplit.length >= 2) {
    const beforeCentavos = centavosSplit[0].trim();
    const reaisSplit = beforeCentavos.split(/\breais?\b|\breal\b/);
    if (reaisSplit.length >= 2) {
      const reaisVal = parsePortugueseWordsToNumber(reaisSplit[0]) ?? 0;
      const centsVal = parsePortugueseWordsToNumber(reaisSplit[1]) ?? 0;
      return (reaisVal + centsVal / 100).toFixed(2);
    }
  }

  const spokenVal = parsePortugueseWordsToNumber(str);
  if (spokenVal !== null && Number.isFinite(spokenVal)) {
    return spokenVal.toFixed(2);
  }

  return null;
};

const addDaysIso = (baseIso: string, deltaDays: number): string => {
  const match = baseIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return baseIso;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  d.setUTCDate(d.getUTCDate() + deltaDays);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/**
 * Normalizes spoken or formatted Portuguese dates into YYYY-MM-DD using todayIso as reference.
 */
export const normalizeSpokenDate = (raw: unknown, todayIso: string): string | null => {
  const str = String(raw ?? '').trim();
  if (!str) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }

  const norm = normalizeSearchText(str);
  if (norm === 'hoje' || norm === 'data de hoje') return todayIso;
  if (norm === 'amanha') return addDaysIso(todayIso, 1);
  if (norm === 'depois de amanha') return addDaysIso(todayIso, 2);
  if (norm === 'ontem') return addDaysIso(todayIso, -1);

  // DD/MM/YYYY or DD/MM/YY or DD-MM-YYYY
  const brMatch = str.match(/^(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?$/);
  if (brMatch) {
    const day = Number(brMatch[1]);
    const month = Number(brMatch[2]);
    let year = brMatch[3] ? Number(brMatch[3]) : Number(todayIso.slice(0, 4));
    if (year < 100) year += 2000;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // "dia 15 de dezembro" / "15 de dezembro de 2026"
  const ptMatch = norm.match(
    /(?:dia\s+)?(\d{1,2})\s+de\s+([a-z]+)(?:\s+de\s+(\d{4}))?/,
  );
  if (ptMatch) {
    const day = Number(ptMatch[1]);
    const month = PT_MONTHS[ptMatch[2]];
    const year = ptMatch[3] ? Number(ptMatch[3]) : Number(todayIso.slice(0, 4));
    if (month && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return null;
};

export const normalizeSpokenMonth = (raw: unknown, todayIso: string): string | null => {
  const str = String(raw ?? '').trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}$/.test(str)) return str;
  const slashMatch = str.match(/^(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const m = Number(slashMatch[1]);
    if (m >= 1 && m <= 12) return `${slashMatch[2]}-${String(m).padStart(2, '0')}`;
  }
  const norm = normalizeSearchText(str);
  if (norm === 'mes atual' || norm === 'este mes' || norm === 'esse mes') {
    return todayIso.slice(0, 7);
  }
  for (const [name, monthNum] of Object.entries(PT_MONTHS)) {
    if (norm.includes(name)) {
      const yearMatch = norm.match(/\b(20\d{2})\b/);
      const year = yearMatch ? yearMatch[1] : todayIso.slice(0, 4);
      return `${year}-${String(monthNum).padStart(2, '0')}`;
    }
  }
  return null;
};

export const normalizeSpokenTime = (raw: unknown): string | null => {
  const str = String(raw ?? '').trim();
  if (!str) return null;
  const hhmm = str.match(/^(\d{1,2})[:hH](\d{2})?$/);
  if (hhmm) {
    const h = Number(hhmm[1]);
    const m = hhmm[2] ? Number(hhmm[2]) : 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  const spoken = normalizeSearchText(str).match(/(\d{1,2})\s*(?:horas?|h)\s*(?:e\s*(\d{1,2})|e\s*meia)?/);
  if (spoken) {
    const h = Number(spoken[1]);
    const m = str.toLowerCase().includes('meia') ? 30 : spoken[2] ? Number(spoken[2]) : 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  return null;
};

export const normalizeSpokenDocument = (raw: unknown): string | null => {
  const digits = onlyDigits(String(raw ?? ''));
  if (!digits) return null;
  if (digits.length === 11 || digits.length === 14) {
    return formatCpfOrCnpj(digits);
  }
  return digits.length >= 6 ? String(raw).trim() : null;
};

export const normalizeSpokenPhone = (raw: unknown): string | null => {
  const digits = onlyDigits(String(raw ?? ''));
  if (digits.length < 8) return null;
  const kind = digits.length >= 11 ? 'celular' : 'fixo';
  return formatBrPhone(digits, kind);
};

/**
 * Strictly resolves a spoken/model value against a predefined list of options.
 * Returns null if no option matches — preventing invented option values.
 */
export const matchOptionStrictly = (
  rawValue: unknown,
  options: VoiceFieldOption[],
): VoiceFieldOption | null => {
  if (!options.length) return null;
  const rawStr = String(rawValue ?? '').trim();
  if (!rawStr) return null;

  const exactVal = options.find((o) => o.value === rawStr);
  if (exactVal) return exactVal;

  const normTarget = normalizeSearchText(rawStr);
  if (!normTarget) return null;

  const exactNorm = options.find(
    (o) =>
      normalizeSearchText(o.value) === normTarget ||
      normalizeSearchText(o.label) === normTarget ||
      (o.aliases || []).some((a) => normalizeSearchText(a) === normTarget),
  );
  if (exactNorm) return exactNorm;

  const partial = options.find((o) => {
    const nVal = normalizeSearchText(o.value);
    const nLbl = normalizeSearchText(o.label);
    return (
      (nLbl.length >= 3 && (nLbl.includes(normTarget) || normTarget.includes(nLbl))) ||
      (nVal.length >= 3 && (nVal.includes(normTarget) || normTarget.includes(nVal))) ||
      (o.aliases || []).some((a) => {
        const na = normalizeSearchText(a);
        return na.length >= 3 && (na.includes(normTarget) || normTarget.includes(na));
      })
    );
  });
  return partial || null;
};

/**
 * Matches an existing system record (client, company, employee, chart account, etc.)
 * strictly from the provided entity list.
 */
export const matchEntityRecord = (
  rawQuery: unknown,
  entities: VoiceEntityRecord[],
): VoiceEntityRecord | null => {
  if (!entities.length) return null;
  const q = String(rawQuery ?? '').trim();
  if (!q) return null;

  const byId = entities.find((e) => e.id === q);
  if (byId) return byId;

  const qDigits = onlyDigits(q);
  if (qDigits.length >= 11) {
    const byDoc = entities.find((e) => {
      const eDigits = onlyDigits(e.doc);
      return eDigits.length >= 11 && eDigits === qDigits;
    });
    if (byDoc) return byDoc;
  }

  const qNorm = normalizeSearchText(q);
  if (!qNorm || qNorm.length < 2) return null;

  const exactName = entities.find((e) => normalizeSearchText(e.label) === qNorm);
  if (exactName) return exactName;

  const containsName = entities.find((e) => {
    const eNorm = normalizeSearchText(e.label);
    return eNorm.includes(qNorm) || qNorm.includes(eNorm);
  });
  if (containsName) return containsName;

  // Token overlap score (helps match "João Silva" -> "João da Silva LTDA")
  const qTokens = qNorm.split(' ').filter((t) => t.length >= 3);
  if (qTokens.length >= 2) {
    let best: { entity: VoiceEntityRecord; score: number } | null = null;
    for (const entity of entities) {
      const eNorm = normalizeSearchText(entity.label);
      const hits = qTokens.filter((tok) => eNorm.includes(tok)).length;
      const ratio = hits / qTokens.length;
      if (ratio >= 0.6 && (!best || ratio > best.score)) {
        best = { entity, score: ratio };
      }
    }
    if (best) return best.entity;
  }

  return null;
};

const isValueEmpty = (val: unknown): boolean => {
  if (val === undefined || val === null) return true;
  if (typeof val === 'string') return val.trim().length === 0;
  return false;
};

const coerceValueForField = (
  field: VoiceFieldSchema,
  rawValue: unknown,
  matchedEntityId: string | undefined,
  context: VoiceFormContext,
): { ok: true; value: unknown; matchedEntity?: VoiceEntityRecord } | { ok: false; reason: string } => {
  if (field.type === 'select' && field.options?.length) {
    const matched = matchOptionStrictly(rawValue, field.options);
    if (!matched) {
      return {
        ok: false,
        reason: `Opção "${String(rawValue)}" não existe no campo "${field.label}".`,
      };
    }
    return { ok: true, value: matched.value };
  }

  if (field.type === 'entity_ref') {
    const groupList = (field.entityGroup && context.entities?.[field.entityGroup]) || [];
    const found =
      (matchedEntityId ? matchEntityRecord(matchedEntityId, groupList) : null) ||
      matchEntityRecord(rawValue, groupList);
    if (!found) {
      return {
        ok: false,
        reason: `Registro "${String(rawValue)}" não localizado no cadastro de ${field.label}.`,
      };
    }
    return { ok: true, value: found.id, matchedEntity: found };
  }

  if (field.type === 'currency') {
    const norm = normalizeSpokenCurrency(rawValue);
    if (norm === null) {
      return {
        ok: false,
        reason: `Valor monetário inválido para "${field.label}": "${String(rawValue)}".`,
      };
    }
    return { ok: true, value: norm };
  }

  if (field.type === 'number') {
    const norm = normalizeSpokenCurrency(rawValue);
    if (norm === null) {
      return {
        ok: false,
        reason: `Número inválido para "${field.label}": "${String(rawValue)}".`,
      };
    }
    const n = Number(norm);
    return { ok: true, value: Number.isInteger(n) ? String(n) : String(n) };
  }

  if (field.type === 'date') {
    const norm = normalizeSpokenDate(rawValue, context.todayIso);
    if (!norm) {
      return {
        ok: false,
        reason: `Data inválida para "${field.label}": "${String(rawValue)}".`,
      };
    }
    return { ok: true, value: norm };
  }

  if (field.type === 'month') {
    const norm = normalizeSpokenMonth(rawValue, context.todayIso);
    if (!norm) {
      return {
        ok: false,
        reason: `Competência inválida para "${field.label}": "${String(rawValue)}".`,
      };
    }
    return { ok: true, value: norm };
  }

  if (field.type === 'time') {
    const norm = normalizeSpokenTime(rawValue);
    if (!norm) {
      return {
        ok: false,
        reason: `Horário inválido para "${field.label}": "${String(rawValue)}".`,
      };
    }
    return { ok: true, value: norm };
  }

  if (field.type === 'cpf_cnpj') {
    const norm = normalizeSpokenDocument(rawValue);
    if (!norm) {
      return {
        ok: false,
        reason: `CPF/CNPJ incompleto para "${field.label}".`,
      };
    }
    return { ok: true, value: norm };
  }

  if (field.type === 'phone') {
    const norm = normalizeSpokenPhone(rawValue);
    if (!norm) {
      return {
        ok: false,
        reason: `Telefone incompleto para "${field.label}".`,
      };
    }
    return { ok: true, value: norm };
  }

  if (field.type === 'boolean') {
    if (typeof rawValue === 'boolean') return { ok: true, value: rawValue };
    const norm = normalizeSearchText(String(rawValue));
    if (['sim', 'true', 'verdadeiro', 'ativar', 'marcar', 'pago', 'quitado'].includes(norm)) {
      return { ok: true, value: true };
    }
    if (['nao', 'false', 'falso', 'desativar', 'desmarcar'].includes(norm)) {
      return { ok: true, value: false };
    }
    return { ok: false, reason: `Valor booleano inválido para "${field.label}".` };
  }

  const textVal = String(rawValue ?? '').trim();
  if (!textVal) {
    return { ok: false, reason: `Valor vazio ignorado para "${field.label}".` };
  }
  return { ok: true, value: textVal };
};

/**
 * Validates every AI patch strictly against the active module's field schema,
 * applies set/append/clear mutations while preserving untouched fields,
 * and computes remaining missing required fields.
 */
export const validateAndApplyVoicePatches = (
  context: VoiceFormContext,
  patches: VoiceFieldPatch[],
): VoiceAppliedResult => {
  const fieldMap = new Map<string, VoiceFieldSchema>(
    context.fields.map((f) => [f.key, f]),
  );
  const nextValues: Record<string, unknown> = { ...context.currentValues };
  const appliedKeys: string[] = [];
  const appliedLabels: string[] = [];
  const matchedEntities: Record<string, VoiceEntityRecord> = {};
  const rejectedNotes: string[] = [];

  for (const patch of patches || []) {
    const field = fieldMap.get(patch.key);
    if (!field) {
      rejectedNotes.push(
        `Campo "${patch.key}" não pertence ao formulário atual (${context.moduleTitle}) e foi ignorado.`,
      );
      continue;
    }

    if (patch.action === 'clear') {
      nextValues[field.key] = field.type === 'boolean' ? false : '';
      appliedKeys.push(field.key);
      appliedLabels.push(`${field.label} (limpo)`);
      continue;
    }

    if (patch.action === 'append') {
      const addition = String(patch.value ?? '').trim();
      if (!addition) continue;
      const existing = String(nextValues[field.key] ?? '').trim();
      nextValues[field.key] = existing ? `${existing} ${addition}` : addition;
      appliedKeys.push(field.key);
      appliedLabels.push(field.label);
      continue;
    }

    // action === 'set'
    const coerced = coerceValueForField(field, patch.value, patch.matchedEntityId, context);
    if (!coerced.ok) {
      rejectedNotes.push(coerced.reason);
      continue;
    }
    nextValues[field.key] = coerced.value;
    if (coerced.matchedEntity) {
      matchedEntities[field.key] = coerced.matchedEntity;
    }
    appliedKeys.push(field.key);
    appliedLabels.push(field.label);
  }

  const missingRequired: VoiceMissingField[] = [];
  for (const field of context.fields) {
    if (field.required && isValueEmpty(nextValues[field.key])) {
      missingRequired.push({
        key: field.key,
        label: field.label,
        reason: `Campo obrigatório "${field.label}" ainda não preenchido.`,
      });
    }
  }

  return {
    nextValues,
    appliedKeys: Array.from(new Set(appliedKeys)),
    appliedLabels: Array.from(new Set(appliedLabels)),
    matchedEntities,
    rejectedNotes,
    missingRequired,
  };
};

export const buildClientEntityRecords = (clients: Client[]): VoiceEntityRecord[] =>
  (clients || [])
    .filter((c) => c.st !== 'inativo')
    .slice(0, 120)
    .map((c) => ({
      id: c.id,
      label: c.nome,
      doc: c.doc || undefined,
      phone: c.tel || undefined,
      email: c.email || undefined,
      address: c.end || undefined,
      extra: {
        codigo: c.codigo,
        regime: c.regime,
        cnae: c.cnae,
      },
    }));

export const buildEmployeeEntityRecords = (employees: HrEmployee[]): VoiceEntityRecord[] =>
  (employees || []).slice(0, 120).map((e) => ({
    id: e.id,
    label: e.nome,
    doc: e.cpf || undefined,
    phone: e.telefone || undefined,
    email: e.email || undefined,
    extra: {
      cargo: e.cargo,
      cli: e.cli,
    },
  }));
