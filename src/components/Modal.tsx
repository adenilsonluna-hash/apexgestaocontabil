import { ReactNode, useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidthClass?: string;
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidthClass = 'max-w-lg',
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === dialogRef.current) onClose();
      }}
      className={`m-auto w-[94vw] ${maxWidthClass} rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-0 text-[#0B1F40] dark:text-[#F1F3F8] shadow-2xl backdrop:bg-black/50`}
    >
      <div className="flex items-center justify-between gap-4 border-b border-[#E0E4EC] dark:border-[#22314D] px-5 py-4">
        <h3 className="text-base font-extrabold tracking-tight">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar janela"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#4B5A73] hover:bg-[#F1F3F9] dark:text-[#B3BFD3] dark:hover:bg-[#17263F] transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="p-5 max-h-[82vh] overflow-y-auto">{children}</div>
    </dialog>
  );
}

interface ConfirmDeleteModalProps {
  open: boolean;
  title?: string;
  description?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDeleteModal({
  open,
  title = 'Confirmar exclusão',
  description = 'Tem certeza que deseja excluir? Esta ação não pode ser desfeita.',
  confirmLabel = 'Confirmar exclusão',
  onConfirm,
  onCancel,
}: ConfirmDeleteModalProps) {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidthClass="max-w-md">
      <div data-testid="confirm-delete-modal" className="space-y-4">
        <p className="text-sm text-[#4B5A73] dark:text-[#B3BFD3] leading-relaxed">{description}</p>
        <div className="flex justify-end gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
          <button
            type="button"
            data-testid="confirm-delete-cancel-btn"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-bold rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] text-[#0B1F40] dark:text-[#F1F3F8] hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            Cancelar
          </button>
          <button
            type="button"
            data-testid="confirm-delete-confirm-btn"
            onClick={onConfirm}
            className="px-4 py-2 text-sm font-bold rounded-xl bg-[#B03A2E] text-white hover:brightness-110 cursor-pointer whitespace-nowrap"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
