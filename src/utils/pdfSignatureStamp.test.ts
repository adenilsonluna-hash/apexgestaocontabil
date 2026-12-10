import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  clampSignaturePlacement,
  computePdfRectFromPercentPlacement,
  getCertificateDaysRemaining,
  stampVisibleSignatureClientPdf,
} from './pdfSignatureStamp';

test('clampSignaturePlacement enforces page bounds and keeps stamp inside page margins', () => {
  const clamped = clampSignaturePlacement(
    { page: 99, xPercent: 90, yPercent: 95, widthPercent: 40, heightPercent: 12 },
    3,
  );
  assert.equal(clamped.page, 3);
  assert.equal(clamped.xPercent, 60);
  assert.equal(clamped.yPercent, 88);
  assert.equal(clamped.widthPercent, 40);
  assert.equal(clamped.heightPercent, 12);
});

test('computePdfRectFromPercentPlacement maps top-left percentages to PDF bottom-left coordinates', () => {
  const rect = computePdfRectFromPercentPlacement(600, 800, {
    page: 1,
    xPercent: 50,
    yPercent: 10,
    widthPercent: 40,
    heightPercent: 10,
  });
  assert.equal(rect.x, 300);
  assert.equal(rect.width, 240);
  assert.equal(rect.height, 80);
  // Top 10% = 80pt from top -> bottom edge is 800 - 80 - 80 = 640pt from bottom
  assert.equal(rect.y, 640);
});

test('stampVisibleSignatureClientPdf embeds A3 visual stamp at chosen page and coordinates', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  pdf.addPage([595, 842]);
  const rawBytes = await pdf.save();

  const { stampedBytes, resolvedPlacement, totalPages } = await stampVisibleSignatureClientPdf(
    rawBytes,
    {
      method: 'a3',
      signerName: 'Maria Souza',
      signerDoc: '123.456.789-00',
      tokenLabel: 'Token USB SafeNet 5110 A3',
      protocol: 'ASS-2026-0099',
      signedAtIso: '2026-05-20T18:10:00.000Z',
      signerIp: '189.10.20.30',
      placement: { page: 1, xPercent: 12, yPercent: 72, widthPercent: 38, heightPercent: 10.5 },
    },
  );

  assert.equal(totalPages, 2);
  assert.equal(resolvedPlacement.page, 1);
  assert.equal(resolvedPlacement.xPercent, 12);
  assert.equal(resolvedPlacement.yPercent, 72);
  assert.ok(stampedBytes.length > rawBytes.length);

  const parsed = await PDFDocument.load(stampedBytes);
  assert.equal(parsed.getPageCount(), 2);
  assert.ok((parsed.getKeywords() || '').includes('AssinaturaDigital:A3'));
});

test('getCertificateDaysRemaining calculates positive and negative expiry days accurately', () => {
  const base = Date.UTC(2026, 4, 20, 12, 0, 0);
  assert.equal(getCertificateDaysRemaining('2026-06-19T12:00:00.000Z', base), 30);
  assert.equal(getCertificateDaysRemaining('2026-05-10T12:00:00.000Z', base), -10);
});
