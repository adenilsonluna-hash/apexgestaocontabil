import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBrazilianPhoneVariants,
  canonicalPhoneMatchKey,
  generateContactsCsvTemplate,
  mergeContactsWithSync,
  parseCsvContacts,
  parseGooglePeopleConnections,
  parseQuickPasteContacts,
  parseVcardContacts,
} from './crmContactsSync';
import { CrmContact } from '../types/crmApex';

test('buildBrazilianPhoneVariants handles 11-digit, 12-digit, and 13-digit BR mobiles', () => {
  const sp = buildBrazilianPhoneVariants('(11) 99142-8830');
  assert.deepEqual(sp, ['5511991428830', '551191428830']);

  const peNoNine = buildBrazilianPhoneVariants('558188776655');
  assert.deepEqual(peNoNine, ['558188776655', '5581988776655']);

  const landline = buildBrazilianPhoneVariants('(11) 3222-4455');
  assert.deepEqual(landline, ['551132224455']);
});

test('canonicalPhoneMatchKey matches Brazilian 12-digit and 13-digit numbers identically', () => {
  assert.equal(
    canonicalPhoneMatchKey('+55 (81) 98888-7777'),
    canonicalPhoneMatchKey('558188887777'),
  );
  assert.equal(
    canonicalPhoneMatchKey('11991428830'),
    canonicalPhoneMatchKey('+55 11 9142-8830'),
  );
});

test('parseCsvContacts parses Brazilian semicolon CSV and Google Contacts comma CSV', () => {
  const brCsv = '\uFEFFNome;WhatsApp;Empresa;E-mail\nAna Paula;(11) 98765-4321;Studio Ana;ana@studio.com\nSem Fone;;Empresa X;x@x.com';
  const brParsed = parseCsvContacts(brCsv);
  assert.equal(brParsed.length, 1);
  assert.equal(brParsed[0].name, 'Ana Paula');
  assert.equal(brParsed[0].phone, '+55 (11) 98765-4321');
  assert.equal(brParsed[0].company, 'Studio Ana');
  assert.equal(brParsed[0].email, 'ana@studio.com');

  const googleCsv =
    'First Name,Last Name,Organization Name,E-mail 1 - Value,Phone 1 - Value\n' +
    'Carlos,Mendes,"Mendes, Ltda",carlos@mendes.com,+55 21 97777-1111 ::: +55 21 3333-2222';
  const googleParsed = parseCsvContacts(googleCsv);
  assert.equal(googleParsed.length, 1);
  assert.equal(googleParsed[0].name, 'Carlos Mendes');
  assert.equal(googleParsed[0].company, 'Mendes, Ltda');
  assert.equal(googleParsed[0].phone, '+55 (21) 97777-1111');
});

test('parseVcardContacts parses Android/iPhone .vcf exports', () => {
  const vcf = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:Fernanda Rocha',
    'ORG:Rocha Contabilidade',
    'TEL;TYPE=CELL:+55 31 99123-4567',
    'EMAIL:fernanda@rocha.com.br',
    'END:VCARD',
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:Sem Telefone',
    'EMAIL:vazio@teste.com',
    'END:VCARD',
  ].join('\n');

  const parsed = parseVcardContacts(vcf);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'Fernanda Rocha');
  assert.equal(parsed[0].company, 'Rocha Contabilidade');
  assert.equal(parsed[0].phone, '+55 (31) 99123-4567');
  assert.equal(parsed[0].email, 'fernanda@rocha.com.br');
  assert.equal(parsed[0].source, 'vcard');
});

test('parseQuickPasteContacts parses free-form pasted contact lines', () => {
  const text = [
    'Roberto Dias, (11) 98111-2233, roberto@dias.com',
    'Juliana Costa - 21999990000',
    'linha invalida sem numero',
  ].join('\n');

  const parsed = parseQuickPasteContacts(text);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, 'Roberto Dias');
  assert.equal(parsed[0].phone, '+55 (11) 98111-2233');
  assert.equal(parsed[0].email, 'roberto@dias.com');
  assert.equal(parsed[1].name, 'Juliana Costa');
  assert.equal(parsed[1].phone, '+55 (21) 99999-0000');
});

test('parseGooglePeopleConnections transforms Google People API response and prioritizes mobile numbers', () => {
  const raw = [
    {
      resourceName: 'people/c1001',
      names: [{ displayName: 'Luciana Prado' }],
      phoneNumbers: [
        { value: '(11) 3111-2222', type: 'work' },
        { value: '+55 11 98222-3333', type: 'mobile' },
      ],
      emailAddresses: [{ value: 'luciana@prado.com.br' }],
      organizations: [{ name: 'Prado Engenharia' }],
    },
    {
      resourceName: 'people/c1002',
      names: [{ displayName: 'Sem Telefone' }],
      emailAddresses: [{ value: 'sem@fone.com' }],
    },
  ];

  const parsed = parseGooglePeopleConnections(raw);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'Luciana Prado');
  assert.equal(parsed[0].phone, '+55 (11) 98222-3333');
  assert.equal(parsed[0].company, 'Prado Engenharia');
  assert.equal(parsed[0].googleResourceName, 'people/c1001');
});

test('mergeContactsWithSync enriches existing WhatsApp contacts from Google Contacts and filters WhatsApp-only matches', () => {
  const existing: CrmContact[] = [
    {
      id: 'ct-wa-1',
      name: '+55 (81) 8888-7777',
      company: '',
      phone: '+55 (81) 8888-7777',
      email: '',
      avatarInitials: 'WA',
      avatarTone: '#10B981',
      notes: '',
      createdAtIso: '2026-11-26T10:00:00.000Z',
      source: 'whatsapp',
      whatsappJid: '558188887777@s.whatsapp.net',
    },
  ];

  const googleBatch = [
    {
      name: 'Pedro Henrique (Cliente VIP)',
      phone: '+55 (81) 98888-7777', // 13 digits — must match 12-digit WhatsApp JID!
      email: 'pedro@vip.com.br',
      company: 'VIP Distribuidora',
      source: 'google' as const,
      googleResourceName: 'people/c1',
    },
    {
      name: 'Contato Que Nao Esta No WhatsApp',
      phone: '+55 (11) 91111-0000',
      email: 'outro@teste.com',
      source: 'google' as const,
      googleResourceName: 'people/c2',
    },
  ];

  const whatsappKeys = new Set([canonicalPhoneMatchKey('558188887777')]);
  const synced = mergeContactsWithSync(existing, googleBatch, {
    onlyExistingWhatsappKeys: whatsappKeys,
    defaultSource: 'google',
  });

  assert.equal(synced.addedCount, 0);
  assert.equal(synced.updatedCount, 1);
  assert.equal(synced.skippedCount, 1);
  assert.equal(synced.matchedWhatsappCount, 1);
  assert.equal(synced.contacts.length, 1);
  assert.equal(synced.contacts[0].name, 'Pedro Henrique (Cliente VIP)');
  assert.equal(synced.contacts[0].email, 'pedro@vip.com.br');
  assert.equal(synced.contacts[0].company, 'VIP Distribuidora');
  assert.equal(synced.contacts[0].whatsappJid, '558188887777@s.whatsapp.net');
});

test('mergeContactsWithSync deduplicates identical numbers within the same incoming batch', () => {
  const res = mergeContactsWithSync(
    [],
    [
      { name: '+55 (11) 99999-1111', phone: '11999991111', source: 'whatsapp' },
      {
        name: 'Lucas Ferreira',
        phone: '+55 11 9999-1111',
        email: 'lucas@ferreira.com',
        source: 'google',
      },
    ],
    { defaultSource: 'csv' },
  );
  assert.equal(res.contacts.length, 1);
  assert.equal(res.addedCount, 1);
  assert.equal(res.updatedCount, 1);
  assert.equal(res.contacts[0].name, 'Lucas Ferreira');
  assert.equal(res.contacts[0].email, 'lucas@ferreira.com');
});

test('generateContactsCsvTemplate produces parseable CSV rows', () => {
  const csv = generateContactsCsvTemplate();
  const parsed = parseCsvContacts(csv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, 'João Silva');
});
