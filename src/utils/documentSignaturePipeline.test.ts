import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  buildOfficeMailtoHref,
  matchCompanyA1Certificate,
  normalizeBrazilianWhatsappHref,
  resolveCompanyManualSignature,
  stampManualSignatureOnPdf,
} from './documentSignaturePipeline';
import { HostedA1CertificateMeta } from '../types/apex';

// 1x1 transparent PNG
const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const SAMPLE_CERTS: HostedA1CertificateMeta[] = [
  {
    id: 'cert-office',
    label: 'APEX Escritório Matriz',
    fileName: 'apex.pfx',
    subjectCn: 'APEX CONTABILIDADE LTDA:12345678000199',
    documentNumber: '12.345.678/0001-99',
    issuerCn: 'AC SOLUTI Multipla v5',
    serialNumber: 'AAA111',
    validFromIso: '2025-01-01T00:00:00.000Z',
    validToIso: '2027-01-01T00:00:00.000Z',
    fingerprintSha256: 'abc123',
    uploadedAtIso: '2025-01-02T00:00:00.000Z',
    isDefault: true,
  },
  {
    id: 'cert-client-b',
    label: 'Padaria Central LTDA',
    fileName: 'padaria.pfx',
    subjectCn: 'PADARIA CENTRAL LTDA:98765432000155',
    documentNumber: '98.765.432/0001-55',
    issuerCn: 'AC Certisign RFB G5',
    serialNumber: 'BBB222',
    validFromIso: '2025-01-01T00:00:00.000Z',
    validToIso: '2027-01-01T00:00:00.000Z',
    fingerprintSha256: 'def456',
    uploadedAtIso: '2025-02-01T00:00:00.000Z',
    isDefault: false,
  },
];

test('normalizeBrazilianWhatsappHref builds clean wa.me URLs with Brazil country code and message', () => {
  assert.equal(
    normalizeBrazilianWhatsappHref('(11) 98765-4321', 'Olá APEX'),
    'https://wa.me/5511987654321?text=Ol%C3%A1%20APEX',
  );
  assert.equal(
    normalizeBrazilianWhatsappHref('+55 62 99988-7766'),
    'https://wa.me/5562999887766',
  );
  assert.equal(normalizeBrazilianWhatsappHref('12345'), null);
});

test('buildOfficeMailtoHref validates email and encodes subject and body', () => {
  assert.equal(
    buildOfficeMailtoHref('contato@apex.com.br', 'Dúvida fiscal', 'Preciso de ajuda'),
    'mailto:contato@apex.com.br?subject=D%C3%BAvida%20fiscal&body=Preciso%20de%20ajuda',
  );
  assert.equal(buildOfficeMailtoHref('invalido'), null);
});

test('resolveCompanyManualSignature prefers company signature and falls back to office signature', () => {
  const fromCompany = resolveCompanyManualSignature(
    {
      nome: 'Padaria Central',
      doc: '98.765.432/0001-55',
      assinaturaManualUrl: SAMPLE_PNG_DATA_URL,
      assinaturaManualNome: 'Carlos Silva',
    },
    {
      nome: 'APEX Contabilidade',
      contador: 'Ana Contadora',
      cpf: '12.345.678/0001-99',
      assinaturaManualUrl: SAMPLE_PNG_DATA_URL,
    },
  );
  assert.equal(fromCompany?.source, 'company');
  assert.equal(fromCompany?.signerName, 'Carlos Silva');

  const fromOffice = resolveCompanyManualSignature(
    { nome: 'Sem Assinatura', doc: '' },
    {
      nome: 'APEX Contabilidade',
      contador: 'Ana Contadora',
      cpf: '12.345.678/0001-99',
      assinaturaManualUrl: SAMPLE_PNG_DATA_URL,
    },
  );
  assert.equal(fromOffice?.source, 'office');
  assert.equal(fromOffice?.signerName, 'Ana Contadora');

  assert.equal(resolveCompanyManualSignature(null, null), null);
});

test('matchCompanyA1Certificate matches by companyId and CNPJ first, skips expired when valid exists, then name, then default', () => {
  const certsWithCompany: HostedA1CertificateMeta[] = [
    ...SAMPLE_CERTS,
    {
      id: 'cert-linked-company',
      label: 'Comercial Gama A1',
      fileName: 'gama.pfx',
      subjectCn: 'COMERCIAL GAMA LTDA:55444333000122',
      documentNumber: '55.444.333/0001-22',
      issuerCn: 'AC Serasa RFB v5',
      serialNumber: 'CCC333',
      validFromIso: '2025-01-01T00:00:00.000Z',
      validToIso: '2028-01-01T00:00:00.000Z',
      fingerprintSha256: 'C'.repeat(64),
      uploadedAtIso: '2025-03-01T00:00:00.000Z',
      isDefault: false,
      companyId: 'cli-gama',
      companyName: 'Comercial Gama',
    },
  ];

  const companyIdMatch = matchCompanyA1Certificate(certsWithCompany, {
    id: 'cli-gama',
    nome: 'Outro Nome Qualquer',
    doc: '',
  });
  assert.equal(companyIdMatch.certificate?.id, 'cert-linked-company');
  assert.equal(companyIdMatch.matchReason, 'company');

  const docMatch = matchCompanyA1Certificate(SAMPLE_CERTS, {
    nome: 'Outra Razão',
    doc: '98765432000155',
  });
  assert.equal(docMatch.certificate?.id, 'cert-client-b');
  assert.equal(docMatch.matchReason, 'document');

  const nameMatch = matchCompanyA1Certificate(SAMPLE_CERTS, {
    nome: 'Padaria Central',
    doc: '',
  });
  assert.equal(nameMatch.certificate?.id, 'cert-client-b');
  assert.equal(nameMatch.matchReason, 'name');

  const defaultMatch = matchCompanyA1Certificate(SAMPLE_CERTS, {
    nome: 'Empresa Nova Ltda',
    doc: '11.111.111/0001-11',
  });
  assert.equal(defaultMatch.certificate?.id, 'cert-office');
  assert.equal(defaultMatch.matchReason, 'default');
});

test('stampManualSignatureOnPdf embeds borderless centered manual signature PNG cleanly onto a real PDF', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const rawPdfBytes = await doc.save();

  const stampedInline = await stampManualSignatureOnPdf(rawPdfBytes, {
    signatureDataUrl: SAMPLE_PNG_DATA_URL,
    signerName: 'Maria Diretora',
    signerDoc: '98.765.432/0001-55',
    signedDateLabel: '03/12/2026',
    mode: 'inline_over_line',
  });

  assert.ok(stampedInline.byteLength > rawPdfBytes.byteLength);
  const reloadedInline = await PDFDocument.load(stampedInline);
  assert.equal(reloadedInline.getPageCount(), 1);

  const stampedStandalone = await stampManualSignatureOnPdf(rawPdfBytes, {
    signatureDataUrl: SAMPLE_PNG_DATA_URL,
    signerName: 'Maria Diretora',
    mode: 'standalone_block',
  });
  assert.ok(stampedStandalone.byteLength > rawPdfBytes.byteLength);
});

test('cleanAndMeasureSignatureRgba removes white paper background and trims empty margins tightly around ink', async () => {
  const { cleanAndMeasureSignatureRgba } = await import('./documentSignaturePipeline');
  const w = 10;
  const h = 6;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Fill entire image with opaque white paper
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 252;
    rgba[i + 1] = 252;
    rgba[i + 2] = 252;
    rgba[i + 3] = 255;
  }
  // Draw dark navy signature stroke at (3..6, 2..3)
  for (let y = 2; y <= 3; y += 1) {
    for (let x = 3; x <= 6; x += 1) {
      const idx = (y * w + x) * 4;
      rgba[idx] = 15;
      rgba[idx + 1] = 30;
      rgba[idx + 2] = 65;
      rgba[idx + 3] = 255;
    }
  }

  const bounds = cleanAndMeasureSignatureRgba(rgba, w, h);
  assert.equal(bounds.removedBackground, true);
  assert.equal(bounds.minX, 3);
  assert.equal(bounds.maxX, 6);
  assert.equal(bounds.minY, 2);
  assert.equal(bounds.maxY, 3);
  assert.equal(bounds.width, 4);
  assert.equal(bounds.height, 2);
  // Corner white pixel must now be transparent
  assert.equal(rgba[3], 0);
  // Ink pixel must remain fully opaque
  assert.equal(rgba[(2 * w + 3) * 4 + 3], 255);
});

test('buildCenteredSignaturePlacementFromMm centers placement horizontally between date and signature line', async () => {
  const { buildCenteredSignaturePlacementFromMm } = await import('./documentSignaturePipeline');
  const placement = buildCenteredSignaturePlacementFromMm({
    page: 1,
    pageWidthMm: 210,
    pageHeightMm: 148.5,
    centerXMm: 105,
    dateBaselineMm: 116,
    sigLineYMm: 130.5,
    slotWidthMm: 68,
  });

  const centerPct = placement.xPercent + placement.widthPercent / 2;
  assert.ok(Math.abs(centerPct - 50) < 0.2, `Expected center at 50%, got ${centerPct}%`);
  assert.ok(placement.heightPercent > 7, 'Expected comfortable vertical height for manual signature');
});

test('cleanAndMeasureSignatureRgba matches shadowed/warm uneven photo paper background to exact receipt background RGB', async () => {
  const { cleanAndMeasureSignatureRgba } = await import('./documentSignaturePipeline');
  const w = 40;
  const h = 20;
  const rgba = new Uint8ClampedArray(w * h * 4);

  // Simulate phone photo lighting gradient: warm cream on left (230,222,208) -> shadowed gray-beige on right (178,172,162)
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const t = x / (w - 1);
      const idx = (y * w + x) * 4;
      rgba[idx] = Math.round(230 - t * 52);
      rgba[idx + 1] = Math.round(222 - t * 50);
      rgba[idx + 2] = Math.round(208 - t * 46);
      rgba[idx + 3] = 255;
    }
  }

  // Draw dark blue ink stroke across the center (x: 10..29, y: 8..11)
  for (let y = 8; y <= 11; y += 1) {
    for (let x = 10; x <= 29; x += 1) {
      const idx = (y * w + x) * 4;
      rgba[idx] = 20;
      rgba[idx + 1] = 48;
      rgba[idx + 2] = 118;
      rgba[idx + 3] = 255;
    }
  }

  const receiptBg: [number, number, number] = [255, 255, 255];
  const bounds = cleanAndMeasureSignatureRgba(rgba, w, h, { fillBackgroundRgb: receiptBg });

  assert.equal(bounds.removedBackground, true);
  assert.deepEqual(bounds.matchedBackgroundRgb, receiptBg);
  assert.equal(bounds.minX, 10);
  assert.equal(bounds.maxX, 29);
  assert.equal(bounds.minY, 8);
  assert.equal(bounds.maxY, 11);

  // Both bright left background AND shadowed right background must now match exact receipt RGB [255, 255, 255]
  const leftBgIdx = (2 * w + 2) * 4;
  assert.deepEqual([rgba[leftBgIdx], rgba[leftBgIdx + 1], rgba[leftBgIdx + 2], rgba[leftBgIdx + 3]], [255, 255, 255, 255]);
  const rightBgIdx = (2 * w + (w - 3)) * 4;
  assert.deepEqual([rgba[rightBgIdx], rgba[rightBgIdx + 1], rgba[rightBgIdx + 2], rgba[rightBgIdx + 3]], [255, 255, 255, 255]);

  // Ink pixels must remain intact blue ink
  const inkIdx = (9 * w + 18) * 4;
  assert.deepEqual([rgba[inkIdx], rgba[inkIdx + 1], rgba[inkIdx + 2], rgba[inkIdx + 3]], [20, 48, 118, 255]);
});

test('cleanAndMeasureSignatureRgba matches gray card background to a custom receipt background RGB', async () => {
  const { cleanAndMeasureSignatureRgba } = await import('./documentSignaturePipeline');
  const w = 16;
  const h = 10;
  const rgba = new Uint8ClampedArray(w * h * 4);

  // Opaque cool-gray background (215, 220, 226)
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 215;
    rgba[i + 1] = 220;
    rgba[i + 2] = 226;
    rgba[i + 3] = 255;
  }
  // Black pen stroke
  for (let x = 5; x <= 10; x += 1) {
    const idx = (5 * w + x) * 4;
    rgba[idx] = 18;
    rgba[idx + 1] = 22;
    rgba[idx + 2] = 28;
    rgba[idx + 3] = 255;
  }

  const customReceiptBg: [number, number, number] = [248, 250, 252];
  const bounds = cleanAndMeasureSignatureRgba(rgba, w, h, { fillBackgroundRgb: customReceiptBg });
  assert.equal(bounds.removedBackground, true);
  assert.equal(bounds.minX, 5);
  assert.equal(bounds.maxX, 10);
  // Corner matches exact custom receipt background color
  assert.deepEqual([rgba[0], rgba[1], rgba[2], rgba[3]], [248, 250, 252, 255]);
  // Ink remains black
  const inkIdx = (5 * w + 7) * 4;
  assert.deepEqual([rgba[inkIdx], rgba[inkIdx + 1], rgba[inkIdx + 2], rgba[inkIdx + 3]], [18, 22, 28, 255]);
});

test('cleanAndMeasureSignatureRgba trims excess transparent borders and inner white paper box for exact centering', async () => {
  const { cleanAndMeasureSignatureRgba } = await import('./documentSignaturePipeline');
  const w = 32;
  const h = 16;
  const rgba = new Uint8ClampedArray(w * h * 4); // starts fully transparent (alpha = 0)

  // Place an asymmetric white paper box inside the transparent canvas (x: 10..27, y: 3..13)
  for (let y = 3; y <= 13; y += 1) {
    for (let x = 10; x <= 27; x += 1) {
      const idx = (y * w + x) * 4;
      rgba[idx] = 250;
      rgba[idx + 1] = 250;
      rgba[idx + 2] = 250;
      rgba[idx + 3] = 255;
    }
  }

  // Draw signature ink inside the white box (x: 14..23, y: 6..10)
  for (let y = 6; y <= 10; y += 1) {
    for (let x = 14; x <= 23; x += 1) {
      const idx = (y * w + x) * 4;
      rgba[idx] = 16;
      rgba[idx + 1] = 32;
      rgba[idx + 2] = 88;
      rgba[idx + 3] = 255;
    }
  }

  const classicoBg: [number, number, number] = [253, 251, 246];
  const bounds = cleanAndMeasureSignatureRgba(rgba, w, h, { fillBackgroundRgb: classicoBg });

  assert.equal(bounds.removedBackground, true);
  assert.equal(bounds.wasTrimmed, true);
  assert.equal(bounds.minX, 14);
  assert.equal(bounds.maxX, 23);
  assert.equal(bounds.minY, 6);
  assert.equal(bounds.maxY, 10);
  assert.equal(bounds.trimmedLeft, 14);
  assert.equal(bounds.trimmedRight, 8);
  assert.equal(bounds.trimmedTop, 6);
  assert.equal(bounds.trimmedBottom, 5);
  // Both formerly transparent corner and formerly white inner box pixels now match Clássico background RGB
  assert.deepEqual([rgba[0], rgba[1], rgba[2], rgba[3]], [253, 251, 246, 255]);
  const innerWhiteIdx = (4 * w + 11) * 4;
  assert.deepEqual(
    [rgba[innerWhiteIdx], rgba[innerWhiteIdx + 1], rgba[innerWhiteIdx + 2], rgba[innerWhiteIdx + 3]],
    [253, 251, 246, 255],
  );
  // Ink remains preserved
  const inkIdx = (8 * w + 18) * 4;
  assert.deepEqual([rgba[inkIdx], rgba[inkIdx + 1], rgba[inkIdx + 2], rgba[inkIdx + 3]], [16, 32, 88, 255]);
});



