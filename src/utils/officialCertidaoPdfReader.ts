import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ParsedOfficialCertidaoMetadata,
  parseOfficialCertidaoText,
} from './certidoes';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_OFFICIAL_PDF_BYTES = 15 * 1024 * 1024; // 15 MB

export interface OfficialPdfInspectionResult {
  ok: true;
  metadata: ParsedOfficialCertidaoMetadata;
}

export interface OfficialPdfInspectionError {
  ok: false;
  error: string;
}

/**
 * Validates that an uploaded file is a genuine PDF (%PDF- signature, <= 15 MB)
 * and extracts official certificate metadata (control code, issue date, expiration date)
 * from pages 1–2 using pdfjs-dist.
 */
export async function inspectOfficialCertidaoPdf(
  file: File,
): Promise<OfficialPdfInspectionResult | OfficialPdfInspectionError> {
  if (!file || file.size === 0) {
    return { ok: false, error: 'Selecione o arquivo PDF oficial baixado do site do órgão.' };
  }
  if (file.size > MAX_OFFICIAL_PDF_BYTES) {
    return { ok: false, error: 'O arquivo PDF oficial excede o limite de 15 MB.' };
  }

  const buffer = await file.arrayBuffer();
  const headerBytes = new Uint8Array(buffer.slice(0, 5));
  const signature = String.fromCharCode(...headerBytes);
  if (signature !== '%PDF-') {
    return {
      ok: false,
      error: 'Arquivo inválido. Anexe o PDF oficial (.pdf) baixado diretamente do portal do órgão.',
    };
  }

  try {
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
    const pdfDoc = await loadingTask.promise;
    const pagesToRead = Math.min(pdfDoc.numPages, 2);
    const chunks: string[] = [];

    for (let p = 1; p <= pagesToRead; p++) {
      const page = await pdfDoc.getPage(p);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ');
      if (pageText) chunks.push(pageText);
    }

    await loadingTask.destroy();
    const metadata = parseOfficialCertidaoText(chunks.join('\n'));
    return { ok: true, metadata };
  } catch {
    // Still accept the valid PDF even if it is an image-scanned official PDF without selectable text
    return { ok: true, metadata: {} };
  }
}
