import * as XLSX from 'xlsx';
import { normalizeWhatsappPhone } from './crmApexEngine';

export type ExtractedContactSource =
  | 'grupo_whatsapp'
  | 'contato_whatsapp'
  | 'google_contatos'
  | 'crm';

export interface ExtractedWhatsappContact {
  id: string;
  name: string;
  phoneDigits: string;
  formattedPhone: string;
  source: ExtractedContactSource;
  groupId?: string;
  groupName?: string;
  email?: string;
  company?: string;
  isAdmin?: boolean;
  jid?: string;
}

export interface WhatsappExtractorGroup {
  id: string;
  subject: string;
  size: number;
  isDemo?: boolean;
  participants: Array<{
    jid: string;
    phoneDigits: string;
    formattedPhone: string;
    name: string;
    isAdmin: boolean;
  }>;
}

export function createDemoWhatsappGroups(): WhatsappExtractorGroup[] {
  return [
    {
      id: 'demo-grp-empresarios@g.us',
      subject: 'Empresários & Contabilidade SP',
      size: 6,
      isDemo: true,
      participants: [
        {
          jid: '5511991428830@s.whatsapp.net',
          phoneDigits: '5511991428830',
          formattedPhone: '+55 (11) 99142-8830',
          name: 'Marina Vasconcelos (Admin)',
          isAdmin: true,
        },
        {
          jid: '5511984321109@s.whatsapp.net',
          phoneDigits: '5511984321109',
          formattedPhone: '+55 (11) 98432-1109',
          name: 'Camila Duarte · Clínica Vida',
          isAdmin: false,
        },
        {
          jid: '5511976542218@s.whatsapp.net',
          phoneDigits: '5511976542218',
          formattedPhone: '+55 (11) 97654-2218',
          name: 'Roberto Teixeira · Construtora Sul',
          isAdmin: false,
        },
        {
          jid: '5511963218840@s.whatsapp.net',
          phoneDigits: '5511963218840',
          formattedPhone: '+55 (11) 96321-8840',
          name: 'Juliana Moreira · Studio JM',
          isAdmin: false,
        },
        {
          jid: '5521995403312@s.whatsapp.net',
          phoneDigits: '5521995403312',
          formattedPhone: '+55 (21) 99540-3312',
          name: 'Marcos Vinícius · Logística RJ',
          isAdmin: false,
        },
        {
          jid: '5511981157720@s.whatsapp.net',
          phoneDigits: '5511981157720',
          formattedPhone: '+55 (11) 98115-7720',
          name: 'Beatriz Ferraz · E-commerce Plus',
          isAdmin: false,
        },
      ],
    },
    {
      id: 'demo-grp-leads@g.us',
      subject: 'Networking Comércio & Serviços',
      size: 5,
      isDemo: true,
      participants: [
        {
          jid: '5511984321109@s.whatsapp.net',
          phoneDigits: '5511984321109',
          formattedPhone: '+55 (11) 98432-1109',
          name: 'Camila Duarte · Clínica Vida',
          isAdmin: false,
        },
        {
          jid: '5531998706614@s.whatsapp.net',
          phoneDigits: '5531998706614',
          formattedPhone: '+55 (31) 99870-6614',
          name: 'Andréia Ribeiro · Gráfica BH',
          isAdmin: true,
        },
        {
          jid: '5541992284510@s.whatsapp.net',
          phoneDigits: '5541992284510',
          formattedPhone: '+55 (41) 99228-4510',
          name: 'Diego Santoro · Distribuidora PR',
          isAdmin: false,
        },
        {
          jid: '5511994025178@s.whatsapp.net',
          phoneDigits: '5511994025178',
          formattedPhone: '+55 (11) 99402-5178',
          name: 'Larissa Peixoto · Estética Prime',
          isAdmin: false,
        },
        {
          jid: '5519991142088@s.whatsapp.net',
          phoneDigits: '5519991142088',
          formattedPhone: '+55 (19) 99114-2088',
          name: 'Gustavo Neres · Agro Campinas',
          isAdmin: false,
        },
      ],
    },
    {
      id: 'demo-grp-clientes@g.us',
      subject: 'Clientes VIP · Avisos Fiscais',
      size: 4,
      isDemo: true,
      participants: [
        {
          jid: '5511988103456@s.whatsapp.net',
          phoneDigits: '5511988103456',
          formattedPhone: '+55 (11) 98810-3456',
          name: 'Daniela Rocha · TechSolutions',
          isAdmin: false,
        },
        {
          jid: '5511977329910@s.whatsapp.net',
          phoneDigits: '5511977329910',
          formattedPhone: '+55 (11) 97732-9910',
          name: 'Fábio Mendes · Auto Center',
          isAdmin: false,
        },
        {
          jid: '5511991428830@s.whatsapp.net',
          phoneDigits: '5511991428830',
          formattedPhone: '+55 (11) 99142-8830',
          name: 'Marina Vasconcelos (Admin)',
          isAdmin: true,
        },
        {
          jid: '5548996123309@s.whatsapp.net',
          phoneDigits: '5548996123309',
          formattedPhone: '+55 (48) 99612-3309',
          name: 'Renata Siqueira · Turismo SC',
          isAdmin: false,
        },
      ],
    },
  ];
}

export interface DeduplicateExtractorOptions {
  removeDuplicates?: boolean;
  adminFilter?: 'all' | 'exclude_admins' | 'only_admins';
  searchQuery?: string;
  onlyUnregistered?: boolean;
  registeredPhoneKeys?: Set<string>;
}

export function canonicalExtractorPhoneKey(phone: string): string {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

/**
 * Builds a canonical Set of phone keys representing every contact/client
 * already registered in the CRM Contacts list OR the ERP Clients database.
 */
export function buildRegisteredClientPhoneKeys(
  crmContacts: ReadonlyArray<{ phone?: string }> = [],
  erpClients: ReadonlyArray<{ tel?: string; socios?: ReadonlyArray<{ tel?: string; nome?: string }> }> = [],
): Set<string> {
  const keys = new Set<string>();
  const addPhone = (raw?: string) => {
    const key = canonicalExtractorPhoneKey(raw || '');
    if (key.length >= 10) keys.add(key);
  };

  for (const ct of crmContacts) {
    addPhone(ct?.phone);
  }
  for (const cl of erpClients) {
    addPhone(cl?.tel);
    if (Array.isArray(cl?.socios)) {
      for (const s of cl.socios) {
        addPhone(s?.tel);
      }
    }
  }
  return keys;
}

export function deduplicateExtractedContacts(
  list: ExtractedWhatsappContact[],
  options: DeduplicateExtractorOptions = {},
): {
  contacts: ExtractedWhatsappContact[];
  duplicatesRemoved: number;
  registeredSkipped: number;
} {
  const removeDuplicates = options.removeDuplicates ?? true;
  const adminFilter = options.adminFilter ?? 'all';
  const query = (options.searchQuery || '').trim().toLowerCase();
  const onlyUnregistered = Boolean(options.onlyUnregistered);
  const registeredKeys = options.registeredPhoneKeys;

  const seen = new Set<string>();
  const output: ExtractedWhatsappContact[] = [];
  let duplicatesRemoved = 0;
  let registeredSkipped = 0;

  for (const item of list) {
    const rawDigits = String(item.phoneDigits || item.formattedPhone || '').replace(/\D+/g, '');
    if (!rawDigits || rawDigits.length < 8) {
      continue;
    }

    if (adminFilter === 'exclude_admins' && item.isAdmin) continue;
    if (adminFilter === 'only_admins' && !item.isAdmin) continue;

    if (query) {
      const hay =
        `${item.name} ${item.formattedPhone} ${item.phoneDigits} ${item.groupName || ''} ${item.company || ''} ${item.email || ''}`.toLowerCase();
      if (!hay.includes(query)) continue;
    }

    const key = canonicalExtractorPhoneKey(rawDigits);
    if (removeDuplicates) {
      if (seen.has(key)) {
        duplicatesRemoved += 1;
        continue;
      }
      seen.add(key);
    }

    if (onlyUnregistered && registeredKeys && registeredKeys.has(key)) {
      registeredSkipped += 1;
      continue;
    }

    output.push(item);
  }

  return { contacts: output, duplicatesRemoved, registeredSkipped };
}

/**
 * Consolidates all participants across selected WhatsApp groups, deduplicating phones
 * and optionally excluding contacts already present in the client database.
 */
export function consolidateWhatsappGroupContacts(
  groups: WhatsappExtractorGroup[],
  options: DeduplicateExtractorOptions = {},
): {
  contacts: ExtractedWhatsappContact[];
  duplicatesRemoved: number;
  registeredSkipped: number;
  totalGroups: number;
} {
  const flattened: ExtractedWhatsappContact[] = groups.flatMap((g) =>
    g.participants.map((p, idx) => ({
      id: `${g.id}-${p.phoneDigits}-${idx}`,
      name: p.name || p.formattedPhone,
      phoneDigits: p.phoneDigits,
      formattedPhone: p.formattedPhone,
      source: 'grupo_whatsapp' as const,
      groupId: g.id,
      groupName: g.subject,
      isAdmin: p.isAdmin,
      jid: p.jid,
    })),
  );

  const res = deduplicateExtractedContacts(flattened, {
    removeDuplicates: true,
    ...options,
  });

  return {
    ...res,
    totalGroups: groups.length,
  };
}

/**
 * Maps live Google Contacts (People API) or previously synced Google contacts in the CRM
 * into the unified exportable format for TXT, CSV, and XLSX generation.
 */
export function mapGoogleContactsToExportable(
  liveGoogleContacts: Array<{
    name: string;
    phone: string;
    email?: string;
    company?: string;
    whatsappJid?: string;
  }>,
  crmGoogleContactsFallback: Array<{
    id: string;
    name: string;
    phone: string;
    email?: string;
    company?: string;
    source?: string;
    whatsappJid?: string;
  }> = [],
): ExtractedWhatsappContact[] {
  const sourceList =
    liveGoogleContacts.length > 0
      ? liveGoogleContacts.map((c, idx) => ({
          id: `google-live-${idx}`,
          name: c.name,
          phone: c.phone,
          email: c.email || '',
          company: c.company || '',
          whatsappJid: c.whatsappJid,
        }))
      : crmGoogleContactsFallback
          .filter((c) => c.source === 'google')
          .map((c) => ({
            id: `google-crm-${c.id}`,
            name: c.name,
            phone: c.phone,
            email: c.email || '',
            company: c.company || '',
            whatsappJid: c.whatsappJid,
          }));

  const mapped: ExtractedWhatsappContact[] = [];
  for (const item of sourceList) {
    const norm = normalizeWhatsappPhone(item.phone || '');
    if (norm.digits.length < 8) continue;
    mapped.push({
      id: item.id,
      name: item.name?.trim() || norm.formatted || norm.digits,
      phoneDigits: norm.digits,
      formattedPhone: norm.formatted || item.phone,
      source: 'google_contatos',
      email: item.email?.trim() || undefined,
      company: item.company?.trim() || undefined,
      jid: item.whatsappJid,
      isAdmin: false,
    });
  }
  return mapped;
}

export function parseManualGroupNumbers(
  rawText: string,
  groupName = 'Lista Colada',
): ExtractedWhatsappContact[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: ExtractedWhatsappContact[] = [];
  lines.forEach((line, idx) => {
    const phoneMatch = line.match(/(\(?\+?\d[\d\s().-]{8,}\d)/);
    if (!phoneMatch) return;
    const normalized = normalizeWhatsappPhone(phoneMatch[1]);
    if (normalized.digits.length < 10) return;

    const namePart = line
      .replace(phoneMatch[0], '')
      .replace(/^[\s,;\-|:]+|[\s,;\-|:]+$/g, '')
      .trim();

    results.push({
      id: `manual-${normalized.digits}-${idx}`,
      name: namePart || normalized.formatted || normalized.digits,
      phoneDigits: normalized.digits,
      formattedPhone: normalized.formatted || normalized.digits,
      source: 'grupo_whatsapp',
      groupName,
      isAdmin: false,
    });
  });

  return results;
}

export function buildContactsTxtExport(
  contacts: ExtractedWhatsappContact[],
  mode: 'name_and_phone' | 'phones_only' = 'name_and_phone',
): string {
  if (mode === 'phones_only') {
    return contacts.map((c) => c.phoneDigits).join('\r\n');
  }
  return contacts
    .map((c) => {
      const groupSuffix = c.groupName ? ` [${c.groupName}]` : '';
      const companySuffix = !c.groupName && c.company ? ` (${c.company})` : '';
      const emailSuffix = c.email ? ` · ${c.email}` : '';
      return `${c.name} - ${c.formattedPhone || c.phoneDigits}${groupSuffix}${companySuffix}${emailSuffix}`;
    })
    .join('\r\n');
}

function escapeCsvField(value: string): string {
  if (/[;"\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

const SOURCE_EXPORT_LABELS: Record<ExtractedContactSource, string> = {
  grupo_whatsapp: 'Grupo WhatsApp',
  contato_whatsapp: 'Contato WhatsApp',
  google_contatos: 'Google Contatos',
  crm: 'CRM APEX',
};

export function buildContactsCsvExport(
  contacts: ExtractedWhatsappContact[],
  options: { includeCompanyEmail?: boolean } = {},
): string {
  const includeExtra = Boolean(options.includeCompanyEmail);
  const header = includeExtra
    ? ['Nome', 'WhatsApp Formatado', 'Número (Dígitos)', 'Empresa', 'E-mail', 'Origem'].join(';')
    : ['Nome', 'WhatsApp Formatado', 'Número (Dígitos)', 'Origem', 'Grupo', 'Admin'].join(';');

  const rows = contacts.map((c) =>
    (includeExtra
      ? [
          c.name,
          c.formattedPhone || c.phoneDigits,
          c.phoneDigits,
          c.company || '',
          c.email || '',
          SOURCE_EXPORT_LABELS[c.source] || c.source,
        ]
      : [
          c.name,
          c.formattedPhone || c.phoneDigits,
          c.phoneDigits,
          SOURCE_EXPORT_LABELS[c.source] || c.source,
          c.groupName || '',
          c.isAdmin ? 'Sim' : 'Não',
        ]
    )
      .map(escapeCsvField)
      .join(';'),
  );
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

export function buildContactsXlsxUint8Array(
  contacts: ExtractedWhatsappContact[],
  sheetName = 'Contatos WhatsApp',
  options: { includeCompanyEmail?: boolean } = {},
): Uint8Array {
  const includeExtra = Boolean(options.includeCompanyEmail);
  const rows = contacts.map((c) =>
    includeExtra
      ? {
          Nome: c.name,
          'WhatsApp Formatado': c.formattedPhone || c.phoneDigits,
          'Número (Dígitos)': c.phoneDigits,
          Empresa: c.company || '',
          'E-mail': c.email || '',
          Origem: SOURCE_EXPORT_LABELS[c.source] || c.source,
        }
      : {
          Nome: c.name,
          'WhatsApp Formatado': c.formattedPhone || c.phoneDigits,
          'Número (Dígitos)': c.phoneDigits,
          Origem: SOURCE_EXPORT_LABELS[c.source] || c.source,
          Grupo: c.groupName || '',
          Admin: c.isAdmin ? 'Sim' : 'Não',
        },
  );

  const worksheet = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [
          includeExtra
            ? {
                Nome: '',
                'WhatsApp Formatado': '',
                'Número (Dígitos)': '',
                Empresa: '',
                'E-mail': '',
                Origem: '',
              }
            : {
                Nome: '',
                'WhatsApp Formatado': '',
                'Número (Dígitos)': '',
                Origem: '',
                Grupo: '',
                Admin: '',
              },
        ],
  );

  worksheet['!cols'] = includeExtra
    ? [
        { wch: 30 },
        { wch: 22 },
        { wch: 18 },
        { wch: 24 },
        { wch: 28 },
        { wch: 18 },
      ]
    : [
        { wch: 30 },
        { wch: 22 },
        { wch: 18 },
        { wch: 18 },
        { wch: 28 },
        { wch: 10 },
      ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  const arrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(arrayBuffer);
}
