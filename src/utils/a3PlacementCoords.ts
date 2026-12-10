import type { AppState, SignaturePlacement } from '../types/apex';
import {
  clampSignaturePlacement,
  computePdfRectFromPercentPlacement,
} from './pdfSignatureStamp';

export interface PdfPageDimensionsPt {
  /** Page width in PDF points (1 pt = 1/72 inch; A4 = 595.28 pt) */
  widthPt: number;
  /** Page height in PDF points (A4 = 841.89 pt) */
  heightPt: number;
}

export const DEFAULT_A4_PAGE_DIMS_PT: PdfPageDimensionsPt = {
  widthPt: 595.28,
  heightPt: 841.89,
};

export interface ExactPdfSignatureCoordinates {
  page: number;
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  /** Bottom-left X in PDF points (used directly by pdf-lib) */
  xPt: number;
  /** Bottom-left Y in PDF points (used directly by pdf-lib) */
  yPt: number;
  /** Stamp width in PDF points */
  widthPt: number;
  /** Stamp height in PDF points */
  heightPt: number;
  /** Top-left X in millimeters for human inspection */
  xMm: number;
  /** Top-left Y in millimeters for human inspection */
  yMm: number;
  pageWidthPt: number;
  pageHeightPt: number;
}

const PT_TO_MM = 25.4 / 72;

/**
 * Computes exact PDF point coordinates (bottom-left origin for pdf-lib) and
 * top-left millimeter offsets for a given percentage-based placement.
 */
export function computeExactPdfCoordinates(
  placement: SignaturePlacement,
  pageDims: PdfPageDimensionsPt = DEFAULT_A4_PAGE_DIMS_PT,
  totalPages = 1,
): ExactPdfSignatureCoordinates {
  const safeWidth = Math.max(72, Number(pageDims.widthPt) || DEFAULT_A4_PAGE_DIMS_PT.widthPt);
  const safeHeight = Math.max(72, Number(pageDims.heightPt) || DEFAULT_A4_PAGE_DIMS_PT.heightPt);
  const clamped = clampSignaturePlacement(placement, Math.max(totalPages, placement.page || 1));
  const rect = computePdfRectFromPercentPlacement(safeWidth, safeHeight, clamped);

  const xMm = Number(((clamped.xPercent / 100) * safeWidth * PT_TO_MM).toFixed(1));
  const yMm = Number(((clamped.yPercent / 100) * safeHeight * PT_TO_MM).toFixed(1));

  return {
    page: clamped.page,
    xPercent: clamped.xPercent,
    yPercent: clamped.yPercent,
    widthPercent: clamped.widthPercent,
    heightPercent: clamped.heightPercent,
    xPt: rect.x,
    yPt: rect.y,
    widthPt: rect.width,
    heightPt: rect.height,
    xMm,
    yMm,
    pageWidthPt: Number(safeWidth.toFixed(2)),
    pageHeightPt: Number(safeHeight.toFixed(2)),
  };
}

/**
 * Compares two SignaturePlacement objects within floating-point tolerance (0.15%).
 */
export function arePlacementsEqual(
  a: SignaturePlacement | null | undefined,
  b: SignaturePlacement | null | undefined,
): boolean {
  if (!a || !b) return false;
  return (
    a.page === b.page &&
    Math.abs(a.xPercent - b.xPercent) < 0.15 &&
    Math.abs(a.yPercent - b.yPercent) < 0.15 &&
    Math.abs(a.widthPercent - b.widthPercent) < 0.15 &&
    Math.abs(a.heightPercent - b.heightPercent) < 0.15
  );
}

/**
 * Applies a drag delta from the bottom-right resize handle, clamping width/height
 * and keeping the stamp completely inside the page boundaries.
 */
export function applyResizeHandleDelta(
  basePlacement: SignaturePlacement,
  deltaWidthPercent: number,
  deltaHeightPercent: number,
  totalPages: number,
): SignaturePlacement {
  const nextWidth = basePlacement.widthPercent + deltaWidthPercent;
  const nextHeight = basePlacement.heightPercent + deltaHeightPercent;
  return clampSignaturePlacement(
    {
      ...basePlacement,
      widthPercent: nextWidth,
      heightPercent: nextHeight,
    },
    totalPages,
  );
}

/**
 * Nudges placement using arrow keys for pixel-accurate alignment over PDF lines.
 */
export function applyKeyboardNudge(
  placement: SignaturePlacement,
  key: string,
  stepPercent: number,
  totalPages: number,
): SignaturePlacement | null {
  const step = Math.max(0.25, Math.min(10, stepPercent));
  switch (key) {
    case 'ArrowLeft':
      return clampSignaturePlacement(
        { ...placement, xPercent: placement.xPercent - step },
        totalPages,
      );
    case 'ArrowRight':
      return clampSignaturePlacement(
        { ...placement, xPercent: placement.xPercent + step },
        totalPages,
      );
    case 'ArrowUp':
      return clampSignaturePlacement(
        { ...placement, yPercent: placement.yPercent - step },
        totalPages,
      );
    case 'ArrowDown':
      return clampSignaturePlacement(
        { ...placement, yPercent: placement.yPercent + step },
        totalPages,
      );
    default:
      return null;
  }
}

/**
 * Formats a concise human-readable summary of saved PDF signature coordinates.
 */
export function formatSavedPlacementSummary(coords: ExactPdfSignatureCoordinates): string {
  return `Pág. ${coords.page} · X ${coords.xPercent.toFixed(1)}% (${Math.round(coords.xPt)} pt) · Y ${coords.yPercent.toFixed(1)}% (${Math.round(coords.yPt)} pt) · ${Math.round(coords.widthPt)}×${Math.round(coords.heightPt)} pt`;
}

/**
 * Pure AppState reducer that persists confirmed A3 signature coordinates
 * inside `state.config.a3Preferences` without clobbering existing A3 fields.
 */
export function persistA3PlacementInState(
  prev: AppState,
  placement: SignaturePlacement,
  nowIso: string = new Date().toISOString(),
): AppState {
  const existing = prev.config.a3Preferences;
  const normalized = clampSignaturePlacement(placement, Math.max(1, placement.page || 1));
  return {
    ...prev,
    config: {
      ...prev.config,
      a3Preferences: {
        defaultProvider: existing?.defaultProvider || 'token_usb_pkcs11',
        defaultTokenLabel: existing?.defaultTokenLabel,
        defaultSignerName: existing?.defaultSignerName,
        defaultSignerDoc: existing?.defaultSignerDoc,
        defaultStampSize: existing?.defaultStampSize || 'padrao',
        savedPlacement: normalized,
        savedPlacementUpdatedAtIso: nowIso,
      },
    },
  };
}
