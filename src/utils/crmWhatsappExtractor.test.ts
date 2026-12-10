import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import {
  buildContactsCsvExport,
  buildContactsTxtExport,
  buildContactsXlsxUint8Array,
  createDemoWhatsappGroups,
  deduplicateExtractedContacts,
  ExtractedWhatsappContact,
  parseManualGroupNumbers,
} from './crmWhatsappExtractor';

test('deduplicateExtractedContacts removes duplicate phone numbers across groups and filters admins', () => {
  const demoGroups = createDemoWhatsappGroups();
  const flat: ExtractedWhatsappContact[] = demoGroups.flatMap((g) =>
    g.participants.map((p, idx) => ({
      id: `${g.id}-${idx}`,
      name: p.name,
      phoneDigits: p.phoneDigits,
      formattedPhone: p.formattedPhone,
      source: 'grupo_whatsapp',
      groupId: g.id,
      groupName: g.subject,
      isAdmin: p.isAdmin,
      jid: p.jid,
    })),
  );

  // Raw demo groups have 6 + 5 + 4 = 15 entries with 2 duplicates across groups
  assert.equal(flat.length, 15);
  const deduped = deduplicateExtractedContacts(flat, { removeDuplicates: true });
  assert.equal(deduped.duplicatesRemoved, 2);
  assert.equal(deduped.contacts.length, 13);

  const withoutAdmins = deduplicateExtractedContacts(flat, {
    removeDuplicates: true,
    adminFilter: 'exclude_admins',
  });
  assert.ok(withoutAdmins.contacts.every((c) => !c.isAdmin));
  assert.equal(withoutAdmins.contacts.length, 11);

  const onlyAdmins = deduplicateExtractedContacts(flat, {
    removeDuplicates: true,
    adminFilter: 'only_admins',
  });
  assert.ok(onlyAdmins.contacts.every((c) => Boolean(c.isAdmin)));
  assert.equal(onlyAdmins.contacts.length, 2);
});

test('TXT, CSV, and XLSX exporters produce valid outputs and readable Excel workbook', () => {
  const sample: ExtractedWhatsappContact[] = [
    {
      id: '1',
      name: 'Camila Duarte',
      phoneDigits: '5511984321109',
      formattedPhone: '+55 (11) 98432-1109',
      source: 'grupo_whatsapp',
      groupName: 'Empresários SP',
      isAdmin: false,
    },
    {
      id: '2',
      name: 'Roberto Teixeira',
      phoneDigits: '5511976542218',
      formattedPhone: '+55 (11) 97654-2218',
      source: 'contato_whatsapp',
      isAdmin: true,
    },
  ];

  const txtNamed = buildContactsTxtExport(sample, 'name_and_phone');
  assert.ok(txtNamed.includes('Camila Duarte - +55 (11) 98432-1109 [Empresários SP]'));

  const txtPhones = buildContactsTxtExport(sample, 'phones_only');
  assert.equal(txtPhones, '5511984321109\r\n5511976542218');

  const csv = buildContactsCsvExport(sample);
  assert.ok(csv.startsWith('\uFEFFNome;WhatsApp Formatado;'));
  assert.ok(csv.includes('Camila Duarte;+55 (11) 98432-1109;5511984321109;Grupo WhatsApp;Empresários SP;Não'));

  const xlsxBytes = buildContactsXlsxUint8Array(sample);
  assert.ok(xlsxBytes instanceof Uint8Array);
  assert.ok(xlsxBytes.byteLength > 100);

  // Round-trip parse the generated XLSX binary to guarantee validity
  const wb = XLSX.read(xlsxBytes, { type: 'array' });
  assert.equal(wb.SheetNames[0], 'Contatos WhatsApp');
  const parsed = XLSX.utils.sheet_to_json<Record<string, string>>(wb.Sheets[wb.SheetNames[0]]);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].Nome, 'Camila Duarte');
  assert.equal(parsed[0]['Número (Dígitos)'], '5511984321109');
  assert.equal(parsed[1].Admin, 'Sim');
});

test('parseManualGroupNumbers parses pasted WhatsApp names and phone numbers', () => {
  const parsed = parseManualGroupNumbers(
    'Maria Souza - (11) 99123-4567\n+55 21 99876-5432',
    'Grupo Manual',
  );
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, 'Maria Souza');
  assert.equal(parsed[0].phoneDigits, '5511991234567');
  assert.equal(parsed[1].groupName, 'Grupo Manual');
});

test('consolidateWhatsappGroupContacts filters out contacts already registered in CRM or ERP client base', async () => {
  const {
    buildRegisteredClientPhoneKeys,
    consolidateWhatsappGroupContacts,
  } = await import('./crmWhatsappExtractor');

  const groups = createDemoWhatsappGroups();
  const registeredKeys = buildRegisteredClientPhoneKeys(
    [{ phone: '+55 (11) 99142-8830' }], // Marina Vasconcelos (already in CRM)
    [{ tel: '(11) 98432-1109' }], // Camila Duarte (already in ERP client base)
  );

  const allConsolidated = consolidateWhatsappGroupContacts(groups);
  assert.equal(allConsolidated.contacts.length, 13);
  assert.equal(allConsolidated.registeredSkipped, 0);

  const onlyNew = consolidateWhatsappGroupContacts(groups, {
    onlyUnregistered: true,
    registeredPhoneKeys: registeredKeys,
  });
  assert.equal(onlyNew.registeredSkipped, 2);
  assert.equal(onlyNew.contacts.length, 11);
  assert.ok(!onlyNew.contacts.some((c) => c.phoneDigits === '5511991428830'));
  assert.ok(!onlyNew.contacts.some((c) => c.phoneDigits === '5511984321109'));
});

test('mapGoogleContactsToExportable and exporters produce TXT, CSV, and XLSX with Empresa and E-mail for Google Contacts', async () => {
  const { mapGoogleContactsToExportable } = await import('./crmWhatsappExtractor');

  const exportable = mapGoogleContactsToExportable([
    {
      name: 'Patrícia Gomes',
      phone: '(11) 99888-7766',
      email: 'patricia@gomes.com.br',
      company: 'Gomes Arquitetura',
    },
    {
      name: 'Sem Telefone',
      phone: '',
    },
  ]);

  assert.equal(exportable.length, 1);
  assert.equal(exportable[0].source, 'google_contatos');
  assert.equal(exportable[0].company, 'Gomes Arquitetura');
  assert.equal(exportable[0].email, 'patricia@gomes.com.br');

  const txt = buildContactsTxtExport(exportable, 'name_and_phone');
  assert.ok(txt.includes('Patrícia Gomes - +55 (11) 99888-7766 (Gomes Arquitetura) · patricia@gomes.com.br'));

  const csv = buildContactsCsvExport(exportable, { includeCompanyEmail: true });
  assert.ok(csv.includes('Nome;WhatsApp Formatado;Número (Dígitos);Empresa;E-mail;Origem'));
  assert.ok(csv.includes('Patrícia Gomes;+55 (11) 99888-7766;5511998887766;Gomes Arquitetura;patricia@gomes.com.br;Google Contatos'));

  const xlsxBytes = buildContactsXlsxUint8Array(exportable, 'Google Contatos', {
    includeCompanyEmail: true,
  });
  const wb = XLSX.read(xlsxBytes, { type: 'array' });
  assert.equal(wb.SheetNames[0], 'Google Contatos');
  const rows = XLSX.utils.sheet_to_json<Record<string, string>>(wb.Sheets['Google Contatos']);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].Empresa, 'Gomes Arquitetura');
  assert.equal(rows[0]['E-mail'], 'patricia@gomes.com.br');
  assert.equal(rows[0].Origem, 'Google Contatos');
});
