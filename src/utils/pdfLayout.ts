import { jsPDF } from 'jspdf';

export interface SafeHeaderColumns {
  leftX: number;
  leftMaxW: number;
  rightX: number;
  rightMaxW: number;
}

export interface ContainedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Computes two non-overlapping horizontal header columns (left + right)
 * with a guaranteed minimum safety gutter in millimeters.
 */
export function computeSafeHeaderColumns(
  pageW: number,
  margin: number,
  rightShare = 0.36,
  gutterMm = 6,
): SafeHeaderColumns {
  const usable = Math.max(40, pageW - margin * 2);
  const safeGutter = Math.max(4, gutterMm);
  const clampedRight = Math.max(0.22, Math.min(0.48, rightShare));
  const rightMaxW = Math.floor((usable - safeGutter) * clampedRight);
  const leftMaxW = Math.max(20, usable - safeGutter - rightMaxW);
  return {
    leftX: margin,
    leftMaxW,
    rightX: pageW - margin,
    rightMaxW,
  };
}

/**
 * Fits a logo/image proportionally inside a target bounding box,
 * centered both vertically and horizontally (or left-aligned when alignLeft is true).
 */
export function computeContainedLogoRect(
  imgW: number,
  imgH: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  alignLeft = false,
): ContainedRect {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  const ratio = Math.min(boxW / safeW, boxH / safeH);
  const w = safeW * ratio;
  const h = safeH * ratio;
  return {
    x: alignLeft ? boxX : boxX + (boxW - w) / 2,
    y: boxY + (boxH - h) / 2,
    w,
    h,
  };
}

/**
 * Truncates single-line text cleanly with an ellipsis so it NEVER exceeds maxWidth (mm).
 */
export function fitPdfText(doc: jsPDF, raw: string, maxWidth: number): string {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text || maxWidth <= 2) return '';
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${text.slice(0, mid).trimEnd()}…`;
    if (doc.getTextWidth(candidate) <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${text.slice(0, lo).trimEnd()}…` : '…';
}

/**
 * Attempts to fit text on one line by gently shrinking the font size down to minSize
 * before falling back to clean ellipsis truncation.
 */
export function fitPdfTextWithShrink(
  doc: jsPDF,
  raw: string,
  maxWidth: number,
  baseSize: number,
  minSize = Math.max(6.5, baseSize - 2.5),
): { text: string; fontSize: number } {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return { text: '', fontSize: baseSize };
  let size = baseSize;
  doc.setFontSize(size);
  while (size > minSize && doc.getTextWidth(text) > maxWidth) {
    size = Math.max(minSize, Number((size - 0.4).toFixed(1)));
    doc.setFontSize(size);
  }
  return {
    text: fitPdfText(doc, text, maxWidth),
    fontSize: size,
  };
}

/**
 * Wraps text into at most `maxLines` lines inside `maxWidth`, applying an ellipsis
 * on the final line if the source text would otherwise overflow the box height.
 */
export function wrapPdfTextToBox(
  doc: jsPDF,
  raw: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean || maxLines <= 0 || maxWidth <= 2) return [];
  const wrapped: string[] = doc.splitTextToSize(clean, maxWidth);
  if (wrapped.length <= maxLines) return wrapped;
  const kept = wrapped.slice(0, maxLines);
  const overflowJoined = [kept[maxLines - 1], ...wrapped.slice(maxLines)].join(' ');
  kept[maxLines - 1] = fitPdfText(doc, overflowJoined, maxWidth);
  return kept;
}
