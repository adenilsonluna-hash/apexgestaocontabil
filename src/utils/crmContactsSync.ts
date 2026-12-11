import { CrmContact, CrmContactSource } from '../types/crmApex.js';
import { getInitials, normalizeWhatsappPhone } from './crmApexEngine.js';
import { uid } from './format.js';

export interface ImportedContactCandidate {
  name: string;
  phone: string;
  company?: string;
  email?: string;
  notes?: string;
  source?: CrmContactSource;
  whatsappJid?: string;
  googleResourceName?: string;
}

export interface ContactsMergeSummary {
  contacts: CrmContact[];
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  matchedWhatsappCount: number;
}

const AVATAR_PALETTE = ['#10B981', '#0EA5E9', '#14B8A6', '#F59E0B', '#6366F1', '#EC4899'];

function pickAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

/**
 * Generates candidate WhatsApp digit sequences for a phone number, including
 * Brazilian 9th-digit toggle (12 vs 13 digits after country code 55) so
 * Baileys onWhatsApp() lookup and contact deduplication always match real JIDs.
 */
export function buildBrazilianPhoneVariants(rawPhone: string): string[] {
  const { digits } = normalizeWhatsappPhone(rawPhone);
  if (!digits || digits.length < 8) return [];

  const variants: string[] = [digits];

  if (digits.startsWith('55') && digits.length === 13) {
    const ddd = digits.slice(2, 4);
    const firstSubscriberDigit = digits[4];
    const rest8 = digits.slice(5);
    if (firstSubscriberDigit === '9') {
      // Alternate without 9th digit (older Brazilian WhatsApp JIDs)
      variants.push(`55${ddd}${rest8}`);
    }
  } else if (digits.startsWith('55') && digits.length === 12) {
    const ddd = digits.slice(2, 4);
    const subscriber8 = digits.slice(4);
    // Brazilian mobile numbers start with 6, 7, 8, or 9
    if (/^[6-9]/.test(subscriber8)) {
      variants.push(`55${ddd}9${subscriber8}`);
    }
  }

  return Array.from(new Set(variants));
}

/**
 * Produces a canonical key for deduplicating and matching contacts across
 * WhatsApp, Google Contacts, CSV, and vCard imports.
 * Normalizes Brazilian 12-digit and 13-digit mobile numbers to the same key.
 */
export function canonicalPhoneMatchKey(rawPhone: string): string {
  const { digits } = normalizeWhatsappPhone(rawPhone);
  if (!digits || digits.length < 8) return '';

  if (digits.startsWith('55') && digits.length === 13 && digits[4] === '9') {
    return `55${digits.slice(2, 4)}${digits.slice(5)}`;
  }
  if (digits.startsWith('55') && digits.length === 12) {
    return digits;
  }
  return digits;
}

function isGenericPhoneLikeName(name: string): boolean {
  const trimmed = String(name || '').trim();
  if (!trimmed) return true;
  if (/^contato(\s+whatsapp)?$/i.test(trimmed)) return true;
  // Mostly digits / phone punctuation
  const stripped = trimmed.replace(/[\d\s+\-().]/g, '');
  return stripped.length < 2;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

function normalizeHeaderName(header: string): string {
  return header
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Parses CSV or TSV text (supports Brazilian `;` separator, Google Contacts CSV export,
 * UTF-8 BOM, and quoted values).
 */
export function parseCsvContacts(rawText: string): ImportedContactCandidate[] {
  const cleanText = String(rawText || '').replace(/^\uFEFF/, '');
  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return [];

  const firstLine = lines[0];
  const semicolonCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter =
    tabCount >= semicolonCount && tabCount >= commaCount && tabCount > 0
      ? '\t'
      : semicolonCount > commaCount
        ? ';'
        : ',';

  const firstCells = splitDelimitedLine(firstLine, delimiter);
  const normalizedHeaders = firstCells.map(normalizeHeaderName);

  const hasRecognizedHeader = normalizedHeaders.some((h) =>
    [
      'nome',
      'name',
      'first name',
      'given name',
      'telefone',
      'celular',
      'whatsapp',
      'phone',
      'phone 1 value',
      'fone',
      'numero',
      'email',
      'e mail',
      'e mail 1 value',
    ].includes(h),
  );

  let idxName = -1;
  let idxFirstName = -1;
  let idxLastName = -1;
  let idxPhone = -1;
  let idxPhoneAlt = -1;
  let idxEmail = -1;
  let idxCompany = -1;
  let idxNotes = -1;

  if (hasRecognizedHeader) {
    normalizedHeaders.forEach((h, idx) => {
      if (idxName === -1 && (h === 'nome' || h === 'name' || h === 'nome completo' || h === 'full name' || h === 'contato')) {
        idxName = idx;
      }
      if (idxFirstName === -1 && (h === 'first name' || h === 'given name' || h === 'primeiro nome')) {
        idxFirstName = idx;
      }
      if (idxLastName === -1 && (h === 'last name' || h === 'family name' || h === 'sobrenome')) {
        idxLastName = idx;
      }
      if (
        idxPhone === -1 &&
        (h === 'whatsapp' ||
          h === 'telefone' ||
          h === 'celular' ||
          h === 'phone' ||
          h === 'phone 1 value' ||
          h === 'mobile' ||
          h === 'fone' ||
          h === 'numero' ||
          h.includes('phone 1 value') ||
          h.includes('whatsapp') ||
          h.includes('celular') ||
          h.includes('telefone'))
      ) {
        idxPhone = idx;
      } else if (
        idxPhoneAlt === -1 &&
        (h.includes('phone 2 value') || h.includes('telefone 2') || h.includes('celular 2'))
      ) {
        idxPhoneAlt = idx;
      }
      if (
        idxEmail === -1 &&
        (h === 'email' ||
          h === 'e mail' ||
          h === 'e mail 1 value' ||
          h.includes('e mail 1 value') ||
          h.includes('email'))
      ) {
        idxEmail = idx;
      }
      if (
        idxCompany === -1 &&
        (h === 'empresa' ||
          h === 'company' ||
          h === 'organization name' ||
          h === 'organization 1 name' ||
          h === 'organizacao')
      ) {
        idxCompany = idx;
      }
      if (idxNotes === -1 && (h === 'notas' || h === 'notes' || h === 'observacoes' || h === 'observacao')) {
        idxNotes = idx;
      }
    });
  } else {
    // Positional fallback: Name, Phone, Email, Company
    idxName = 0;
    idxPhone = 1;
    idxEmail = 2;
    idxCompany = 3;
  }

  const startRow = hasRecognizedHeader ? 1 : 0;
  const results: ImportedContactCandidate[] = [];

  for (let r = startRow; r < lines.length; r += 1) {
    const cells = splitDelimitedLine(lines[r], delimiter);
    const rawName =
      idxName >= 0 && cells[idxName]
        ? cells[idxName]
        : [
            idxFirstName >= 0 ? cells[idxFirstName] || '' : '',
            idxLastName >= 0 ? cells[idxLastName] || '' : '',
          ]
            .filter(Boolean)
            .join(' ')
            .trim();

    let rawPhone = (idxPhone >= 0 ? cells[idxPhone] : '') || (idxPhoneAlt >= 0 ? cells[idxPhoneAlt] : '') || '';
    // Google Contacts CSV can join multiple numbers with " ::: "
    if (rawPhone.includes(':::')) {
      rawPhone = rawPhone.split(':::')[0].trim();
    }
    const normalized = normalizeWhatsappPhone(rawPhone);
    if (!normalized.digits || normalized.digits.length < 8) continue;

    const rawEmail = idxEmail >= 0 ? (cells[idxEmail] || '').split(':::')[0].trim() : '';
    const rawCompany = idxCompany >= 0 ? (cells[idxCompany] || '').trim() : '';
    const rawNotes = idxNotes >= 0 ? (cells[idxNotes] || '').trim() : '';

    results.push({
      name: rawName || normalized.formatted || 'Contato Importado',
      phone: normalized.formatted || rawPhone.trim(),
      email: rawEmail,
      company: rawCompany,
      notes: rawNotes,
      source: 'csv',
    });
  }

  return results;
}

function decodeQuotedPrintableUtf8(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    if (input[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(input.slice(i + 1, i + 3))) {
      bytes.push(parseInt(input.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(input.charCodeAt(i));
    }
  }
  try {
    return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
  } catch {
    return input;
  }
}

/**
 * Parses standard vCard (.vcf) files exported from Android, iPhone, or Google Contacts.
 */
export function parseVcardContacts(vcfText: string): ImportedContactCandidate[] {
  // Unfold soft line breaks (CRLF/LF followed by space or tab) and quoted-printable soft breaks
  const unfolded = String(vcfText || '')
    .replace(/^\uFEFF/, '')
    .replace(/=\r?\n/g, '')
    .replace(/\r?\n[ \t]/g, '');

  const blocks = unfolded.split(/BEGIN:VCARD/i).slice(1);
  const results: ImportedContactCandidate[] = [];

  for (const block of blocks) {
    const endIdx = block.search(/END:VCARD/i);
    const body = endIdx >= 0 ? block.slice(0, endIdx) : block;
    const lines = body.split(/\r?\n/).filter((l) => l.trim().length > 0);

    let fullName = '';
    let fallbackN = '';
    let bestPhone = '';
    let email = '';
    let company = '';
    let notes = '';

    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const metaRaw = line.slice(0, colonIdx).toUpperCase();
      let val = line.slice(colonIdx + 1).trim();
      if (!val) continue;

      if (metaRaw.includes('QUOTED-PRINTABLE')) {
        val = decodeQuotedPrintableUtf8(val);
      }

      const key = metaRaw.split(';')[0].replace(/^ITEM\d+\./, '');

      if (key === 'FN' && !fullName) {
        fullName = val;
      } else if (key === 'N' && !fallbackN) {
        const parts = val.split(';').map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 2) {
          fallbackN = `${parts[1]} ${parts[0]}`.trim();
        } else if (parts[0]) {
          fallbackN = parts[0];
        }
      } else if (key === 'TEL') {
        const clean = normalizeWhatsappPhone(val);
        if (clean.digits.length >= 8) {
          if (!bestPhone || metaRaw.includes('CELL') || metaRaw.includes('WHATSAPP')) {
            bestPhone = clean.formatted || val;
          }
        }
      } else if (key === 'EMAIL' && !email) {
        email = val;
      } else if (key === 'ORG' && !company) {
        company = val.split(';')[0].trim();
      } else if (key === 'NOTE' && !notes) {
        notes = val.replace(/\\n/g, '\n');
      }
    }

    if (!bestPhone) continue;
    const resolvedName = (fullName || fallbackN || bestPhone).trim();
    results.push({
      name: resolvedName,
      phone: bestPhone,
      email,
      company,
      notes,
      source: 'vcard',
    });
  }

  return results;
}

/**
 * Parses quick pasted lines like:
 * - "João Silva, (11) 99999-8888, joao@empresa.com"
 * - "Maria Oliveira - 11988887777"
 * - "11977776666 Carlos Souza"
 */
export function parseQuickPasteContacts(rawText: string): ImportedContactCandidate[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: ImportedContactCandidate[] = [];

  for (const line of lines) {
    const emailMatch = line.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    const email = emailMatch ? emailMatch[0] : '';
    const withoutEmail = email ? line.replace(email, ' ') : line;

    // Look for a phone token with at least 8 digits (including optional leading + or opening parenthesis)
    const phoneMatch = withoutEmail.match(/(?:\+?\s*\(?\d[\d\s().-]{7,}\d)/);
    if (!phoneMatch) continue;

    const normalized = normalizeWhatsappPhone(phoneMatch[0]);
    if (!normalized.digits || normalized.digits.length < 8) continue;

    const namePart = withoutEmail
      .replace(phoneMatch[0], ' ')
      .replace(/[,;|/\-–—]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    results.push({
      name: namePart || normalized.formatted || 'Contato',
      phone: normalized.formatted || phoneMatch[0].trim(),
      email,
      company: '',
      notes: '',
      source: 'csv',
    });
  }

  return results;
}

interface GooglePersonRaw {
  resourceName?: string;
  names?: Array<{ displayName?: string; givenName?: string; familyName?: string }>;
  phoneNumbers?: Array<{ value?: string; canonicalForm?: string; type?: string }>;
  emailAddresses?: Array<{ value?: string }>;
  organizations?: Array<{ name?: string; title?: string }>;
  biographies?: Array<{ value?: string }>;
}

/**
 * Converts Google People API `connections` records into CRM contact candidates.
 */
export function parseGooglePeopleConnections(
  connections: unknown[],
): ImportedContactCandidate[] {
  if (!Array.isArray(connections)) return [];
  const results: ImportedContactCandidate[] = [];

  for (const item of connections) {
    if (!item || typeof item !== 'object') continue;
    const person = item as GooglePersonRaw;

    const phones = Array.isArray(person.phoneNumbers) ? person.phoneNumbers : [];
    const validPhones = phones
      .map((p) => {
        const raw = p.canonicalForm || p.value || '';
        const normalized = normalizeWhatsappPhone(raw);
        return {
          raw,
          digits: normalized.digits,
          formatted: normalized.formatted,
          isMobile: /mobile|cell|whatsapp/i.test(String(p.type || '')),
        };
      })
      .filter((p) => p.digits.length >= 8);

    if (validPhones.length === 0) continue;

    // Prefer mobile phone first
    validPhones.sort((a, b) => Number(b.isMobile) - Number(a.isMobile));
    const chosenPhone = validPhones[0];

    const firstNameObj = Array.isArray(person.names) ? person.names[0] : undefined;
    const displayName =
      firstNameObj?.displayName?.trim() ||
      [firstNameObj?.givenName, firstNameObj?.familyName].filter(Boolean).join(' ').trim() ||
      chosenPhone.formatted;

    const email = Array.isArray(person.emailAddresses)
      ? String(person.emailAddresses[0]?.value || '').trim()
      : '';
    const company = Array.isArray(person.organizations)
      ? String(person.organizations[0]?.name || '').trim()
      : '';
    const notes = Array.isArray(person.biographies)
      ? String(person.biographies[0]?.value || '').trim().slice(0, 400)
      : '';

    results.push({
      name: displayName,
      phone: chosenPhone.formatted || chosenPhone.raw,
      email,
      company,
      notes,
      source: 'google',
      googleResourceName: person.resourceName,
    });
  }

  return results;
}

/**
 * Merges incoming contacts (from WhatsApp, Google Contacts, CSV, vCard, or APEX ERP)
 * into the existing CRM contact list without creating duplicates.
 *
 * When `onlyExistingWhatsappKeys` is provided, only contacts matching an existing
 * WhatsApp phone key are imported/updated (enabling "Sincronizar Google Contatos
 * com os contatos já existentes no WhatsApp").
 */
export function mergeContactsWithSync(
  existingContacts: CrmContact[],
  incomingCandidates: ImportedContactCandidate[],
  options: {
    onlyExistingWhatsappKeys?: Set<string>;
    defaultSource: CrmContactSource;
    nowIso?: string;
  },
): ContactsMergeSummary {
  const nowIso = options.nowIso || new Date().toISOString();
  const cloned: CrmContact[] = existingContacts.map((c) => ({ ...c }));
  const byPhoneKey = new Map<string, CrmContact>();

  cloned.forEach((c) => {
    const key = canonicalPhoneMatchKey(c.phone);
    if (key && !byPhoneKey.has(key)) {
      byPhoneKey.set(key, c);
    }
  });

  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let matchedWhatsappCount = 0;

  const newContactsToPrepend: CrmContact[] = [];

  for (const cand of incomingCandidates) {
    const key = canonicalPhoneMatchKey(cand.phone);
    if (!key) {
      skippedCount += 1;
      continue;
    }

    const matchesWhatsappFilter = options.onlyExistingWhatsappKeys
      ? options.onlyExistingWhatsappKeys.has(key)
      : true;

    if (!matchesWhatsappFilter) {
      skippedCount += 1;
      continue;
    }

    if (options.onlyExistingWhatsappKeys && matchesWhatsappFilter) {
      matchedWhatsappCount += 1;
    }

    const normalized = normalizeWhatsappPhone(cand.phone);
    const formattedPhone = normalized.formatted || cand.phone.trim();
    const existingContact = byPhoneKey.get(key);

    if (existingContact) {
      let changed = false;

      // Upgrade generic/phone-only name (e.g. from raw WhatsApp JID) with a real name
      if (
        cand.name?.trim() &&
        !isGenericPhoneLikeName(cand.name) &&
        (isGenericPhoneLikeName(existingContact.name) ||
          (cand.source === 'google' && existingContact.source === 'whatsapp'))
      ) {
        existingContact.name = cand.name.trim();
        existingContact.avatarInitials = getInitials(existingContact.name);
        changed = true;
      }

      if (!existingContact.email && cand.email?.trim()) {
        existingContact.email = cand.email.trim();
        changed = true;
      }
      if (!existingContact.company && cand.company?.trim()) {
        existingContact.company = cand.company.trim();
        changed = true;
      }
      if (!existingContact.notes && cand.notes?.trim()) {
        existingContact.notes = cand.notes.trim();
        changed = true;
      }
      if (!existingContact.whatsappJid && cand.whatsappJid?.trim()) {
        existingContact.whatsappJid = cand.whatsappJid.trim();
        changed = true;
      }
      if (!existingContact.googleResourceName && cand.googleResourceName?.trim()) {
        existingContact.googleResourceName = cand.googleResourceName.trim();
        changed = true;
      }
      if (
        formattedPhone &&
        existingContact.phone !== formattedPhone &&
        !existingContact.phone.startsWith('+')
      ) {
        existingContact.phone = formattedPhone;
        changed = true;
      }

      if (changed) {
        updatedCount += 1;
      } else {
        skippedCount += 1;
      }
      continue;
    }

    const cleanName = cand.name?.trim() || formattedPhone || 'Contato';
    const created: CrmContact = {
      id: `ct-${uid()}`,
      name: cleanName,
      company: cand.company?.trim() || '',
      phone: formattedPhone,
      email: cand.email?.trim() || '',
      avatarInitials: getInitials(cleanName),
      avatarTone: pickAvatarTone(cleanName + key),
      notes: cand.notes?.trim() || '',
      createdAtIso: nowIso,
      source: cand.source || options.defaultSource,
      whatsappJid: cand.whatsappJid,
      googleResourceName: cand.googleResourceName,
    };

    newContactsToPrepend.push(created);
    byPhoneKey.set(key, created);
    addedCount += 1;
  }

  return {
    contacts: [...newContactsToPrepend, ...cloned],
    addedCount,
    updatedCount,
    skippedCount,
    matchedWhatsappCount,
  };
}

export function generateContactsCsvTemplate(): string {
  return [
    'Nome;WhatsApp;Empresa;E-mail;Observações',
    'João Silva;(11) 99999-8888;Silva Comércio Ltda;joao@silvacomercio.com.br;Cliente interessado em BPO',
    'Maria Oliveira;(21) 98888-7777;Clínica Bem Estar;maria@bemestar.com.br;Retornar proposta na quinta',
  ].join('\n');
}
