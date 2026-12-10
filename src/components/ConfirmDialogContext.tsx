import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  buildDeleteConfirmationCopy,
  ConfirmActionOptions,
  DeleteCopyInput,
} from '../utils/confirmDelete';
import { brl } from '../utils/format';
import { Modal } from './Modal';

interface ConfirmDialogContextValue {
  confirmAction: (options: ConfirmActionOptions) => Promise<boolean>;
  confirmDelete: (input: DeleteCopyInput) => Promise<boolean>;
}

interface PendingDialogState {
  options: ConfirmActionOptions;
  resolve: (accepted: boolean) => void;
}

const ConfirmDialogContext = createContext<ConfirmDialogContextValue | null>(null);

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingDialogState | null>(null);
  const queueRef = useRef<PendingDialogState[]>([]);

  const showNext = useCallback(() => {
    const next = queueRef.current.shift() || null;
    setPending(next);
  }, []);

  const confirmAction = useCallback((options: ConfirmActionOptions): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      setPending((current) => {
        if (!current) {
          return { options, resolve };
        }
        queueRef.current.push({ options, resolve });
        return current;
      });
    });
  }, []);

  const confirmDelete = useCallback(
    (input: DeleteCopyInput): Promise<boolean> => {
      const copy = buildDeleteConfirmationCopy(input);
      return confirmAction({
        title: copy.title,
        description: copy.description,
        entityName: input.entityName || input.itemName,
        amount: input.amount,
        warningNote: copy.warningNote,
        confirmLabel: copy.confirmLabel,
        cancelLabel: copy.cancelLabel,
        tone: input.verb === 'estornar' ? 'warning' : 'danger',
      });
    },
    [confirmAction],
  );

  const settleCurrent = (accepted: boolean) => {
    setPending((current) => {
      if (current) {
        current.resolve(accepted);
      }
      return null;
    });
    setTimeout(showNext, 0);
  };

  const tone = pending?.options.tone || 'danger';
  const hasAmount =
    typeof pending?.options.amount === 'number' &&
    Number.isFinite(pending.options.amount) &&
    pending.options.amount > 0;

  return (
    <ConfirmDialogContext.Provider value={{ confirmAction, confirmDelete }}>
      {children}
      <Modal
        open={Boolean(pending)}
        title={pending?.options.title || 'Confirmar exclusão'}
        onClose={() => settleCurrent(false)}
        maxWidthClass="max-w-md"
      >
        {pending && (
          <div data-testid="global-confirm-dialog" className="space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  tone === 'warning'
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                    : 'bg-rose-100 text-[#B03A2E] dark:bg-rose-500/15 dark:text-rose-300'
                }`}
              >
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <p
                  data-testid="confirm-dialog-description"
                  className="text-sm font-semibold text-[#0B1F40] dark:text-[#F1F3F8] leading-relaxed"
                >
                  {pending.options.description}
                </p>
                {hasAmount && (
                  <div className="text-xs font-mono-num font-extrabold text-[#B03A2E] dark:text-rose-300">
                    Valor afetado: {brl(pending.options.amount)}
                  </div>
                )}
                {pending.options.warningNote && (
                  <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                    {pending.options.warningNote}
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
              <button
                type="button"
                data-testid="confirm-dialog-cancel-btn"
                onClick={() => settleCurrent(false)}
                className="px-4 py-2 text-xs font-bold rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] text-[#0B1F40] dark:text-[#F1F3F8] hover:opacity-90 cursor-pointer whitespace-nowrap"
              >
                {pending.options.cancelLabel || 'Cancelar'}
              </button>
              <button
                type="button"
                data-testid="confirm-dialog-confirm-btn"
                onClick={() => settleCurrent(true)}
                className={`px-4 py-2 text-xs font-extrabold rounded-xl text-white hover:brightness-110 cursor-pointer whitespace-nowrap ${
                  tone === 'warning' ? 'bg-amber-600' : 'bg-[#B03A2E]'
                }`}
              >
                {pending.options.confirmLabel || 'Confirmar exclusão'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </ConfirmDialogContext.Provider>
  );
}

export function useConfirmAction(): ConfirmDialogContextValue {
  const ctx = useContext(ConfirmDialogContext);
  if (!ctx) {
    throw new Error('useConfirmAction deve ser utilizado dentro de ConfirmDialogProvider.');
  }
  return ctx;
}
