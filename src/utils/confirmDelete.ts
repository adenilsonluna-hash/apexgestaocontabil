import { PreviewTarget } from '../components/FilePreviewModal';
import { brl } from './format';

export interface ConfirmActionOptions {
  title?: string;
  description: string;
  entityName?: string;
  amount?: number;
  warningNote?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning';
}

export interface DeleteCopyInput {
  entityKind?: string;
  entityLabel?: string;
  entityName?: string;
  itemName?: string;
  amount?: number;
  extraDetail?: string;
  details?: string;
  extraWarning?: string;
  confirmLabel?: string;
  verb?: 'excluir' | 'remover' | 'estornar' | 'limpar';
}

export interface NormalizedConfirmDialogCopy {
  title: string;
  description: string;
  amountLabel?: string;
  warningNote: string;
  confirmLabel: string;
  cancelLabel: string;
}

const VERB_LABELS: Record<NonNullable<DeleteCopyInput['verb']>, { title: string; cta: string; infinitive: string }> = {
  excluir: { title: 'Confirmar exclusão', cta: 'Confirmar exclusão', infinitive: 'excluir' },
  remover: { title: 'Confirmar remoção', cta: 'Confirmar remoção', infinitive: 'remover' },
  estornar: { title: 'Confirmar estorno', cta: 'Confirmar estorno', infinitive: 'estornar' },
  limpar: { title: 'Confirmar limpeza', cta: 'Confirmar limpeza', infinitive: 'limpar' },
};

/**
 * Pure helper that standardizes confirmation copy across the entire system so
 * users and financial values are never deleted without explicit confirmation.
 */
export function buildDeleteConfirmationCopy(input: DeleteCopyInput): NormalizedConfirmDialogCopy {
  const verb = input.verb || 'excluir';
  const meta = VERB_LABELS[verb];
  const cleanKind = String(input.entityKind || input.entityLabel || 'registro').trim();
  const cleanName = String(input.entityName || input.itemName || '').trim();
  const hasAmount = typeof input.amount === 'number' && Number.isFinite(input.amount) && input.amount > 0;
  const amountLabel = hasAmount ? brl(input.amount) : undefined;

  const subject = cleanName ? `${cleanKind} "${cleanName}"` : cleanKind;
  const valueSegment = amountLabel ? ` no valor de ${amountLabel}` : '';
  const detailText = String(input.extraDetail || input.details || '').trim();
  const extraSegment = detailText ? ` ${detailText}` : '';
  const customWarning = String(input.extraWarning || '').trim();

  return {
    title: `${meta.title} — ${cleanKind.charAt(0).toUpperCase()}${cleanKind.slice(1)}`,
    description: `Deseja realmente ${meta.infinitive} ${subject}${valueSegment}?${extraSegment}`,
    amountLabel,
    warningNote:
      customWarning || 'Esta ação altera os registros salvos e não pode ser desfeita automaticamente.',
    confirmLabel: String(input.confirmLabel || '').trim() || meta.cta,
    cancelLabel: 'Cancelar',
  };
}

/**
 * Ensures any generated PDF Blob is passed safely to FilePreviewModal without
 * relying on ephemeral `blob:` URLs that `resolveStoredBlob` intentionally rejects.
 */
export function buildPdfPreviewTarget(params: {
  name: string;
  blob: Blob;
  aid?: string;
  docId?: string;
  driveWebViewLink?: string;
}): PreviewTarget {
  const trimmed = String(params.name || 'documento.pdf').trim();
  const safeName = /\.pdf$/i.test(trimmed) ? trimmed : `${trimmed}.pdf`;
  const pdfBlob =
    params.blob.type === 'application/pdf'
      ? params.blob
      : new Blob([params.blob], { type: 'application/pdf' });

  return {
    mode: 'preview',
    name: safeName,
    url: '',
    blob: pdfBlob,
    aid: params.aid,
    docId: params.docId,
    driveWebViewLink: params.driveWebViewLink,
  };
}

/**
 * Normalizes any PreviewTarget before opening FilePreviewModal so that
 * callers passing a PDF Blob or a non-pdf filename still render reliably.
 */
export function normalizePreviewTarget(target: PreviewTarget): PreviewTarget {
  if (target.blob && target.blob.size > 0) {
    const isPdf =
      target.blob.type === 'application/pdf' || /\.pdf$/i.test(String(target.name || ''));
    return {
      ...target,
      name: isPdf && !/\.pdf$/i.test(target.name) ? `${target.name}.pdf` : target.name,
      url: target.url && !target.url.startsWith('blob:') ? target.url : '',
      blob:
        isPdf && target.blob.type !== 'application/pdf'
          ? new Blob([target.blob], { type: 'application/pdf' })
          : target.blob,
    };
  }
  return target;
}
