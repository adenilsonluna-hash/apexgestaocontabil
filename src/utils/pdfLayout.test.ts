import test from 'node:test';
import assert from 'node:assert/strict';
import { jsPDF } from 'jspdf';
import {
  computeContainedLogoRect,
  computeSafeHeaderColumns,
  fitPdfText,
  fitPdfTextWithShrink,
  wrapPdfTextToBox,
} from './pdfLayout';

test('computeSafeHeaderColumns guarantees non-overlapping left and right zones with gutter', () => {
  const cols = computeSafeHeaderColumns(210, 13, 0.36, 6);
  assert.equal(cols.leftX, 13);
  assert.equal(cols.rightX, 197);
  const leftEnd = cols.leftX + cols.leftMaxW;
  const rightStart = cols.rightX - cols.rightMaxW;
  assert.ok(rightStart - leftEnd >= 6, `Expected >= 6mm gutter, got ${rightStart - leftEnd}`);
});

test('computeContainedLogoRect preserves aspect ratio and stays inside bounding box', () => {
  const wide = computeContainedLogoRect(400, 100, 10, 5, 40, 20);
  assert.ok(wide.w <= 40.001 && wide.h <= 20.001);
  assert.equal(Math.round(wide.w / wide.h), 4);
  assert.ok(wide.y >= 5 && wide.y + wide.h <= 25.001);

  const tall = computeContainedLogoRect(100, 300, 10, 5, 40, 20, true);
  assert.ok(tall.w <= 40.001 && tall.h <= 20.001);
  assert.equal(tall.x, 10);
});

test('fitPdfText, fitPdfTextWithShrink, and wrapPdfTextToBox strictly respect maxWidth and maxLines', () => {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);

  const longTitle =
    'DEMONSTRAÇÃO EXTENSA DE RESULTADOS E RELATÓRIO GERENCIAL COMPLETO PARA EMPRESAS DO SIMPLES NACIONAL';
  const fitted = fitPdfText(doc, longTitle, 80);
  assert.ok(fitted.endsWith('…'));
  assert.ok(doc.getTextWidth(fitted) <= 80.1);

  const shrunk = fitPdfTextWithShrink(doc, longTitle, 90, 12, 8);
  assert.ok(shrunk.fontSize >= 8 && shrunk.fontSize <= 12);
  doc.setFontSize(shrunk.fontSize);
  assert.ok(doc.getTextWidth(shrunk.text) <= 90.1);

  doc.setFontSize(8.5);
  const lines = wrapPdfTextToBox(doc, longTitle, 60, 2);
  assert.equal(lines.length, 2);
  assert.ok(lines[1].endsWith('…'));
  lines.forEach((ln) => assert.ok(doc.getTextWidth(ln) <= 60.1));
});
