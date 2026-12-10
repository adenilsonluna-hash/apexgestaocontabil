import { DragEvent, useRef, useState } from 'react';
import { Paperclip, Trash2, Upload } from 'lucide-react';
import { formatFileSize } from '../utils/format';
import { HR_ATTACHMENT_CATEGORIES, HR_QUICK_DOC_TYPES } from '../utils/hr';

export interface HrDraftAttachment {
  id: string;
  file: File;
  categoria: string;
  referencia?: string;
}

interface HrAttachmentPickerProps {
  selectedCategory: string;
  onCategoryChange: (categoria: string) => void;
  referencia?: string;
  onReferenciaChange?: (value: string) => void;
  title?: string;
  selectAriaLabel?: string;
  buttonLabel?: string;
  accept?: string;
  disabled?: boolean;
  onFilesSelected: (files: FileList, categoria: string, referencia?: string) => void | Promise<void>;
  drafts?: HrDraftAttachment[];
  onChangeDraftCategory?: (draftId: string, categoria: string) => void;
  onRemoveDraft?: (draftId: string) => void;
}

export function HrAttachmentPicker({
  selectedCategory,
  onCategoryChange,
  referencia = '',
  onReferenciaChange,
  title = 'Anexar documentos',
  selectAriaLabel = 'Tipo de documento',
  buttonLabel = 'Selecionar arquivo(s)',
  accept = '.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.csv,.xlsx,.xls,.txt',
  disabled = false,
  onFilesSelected,
  drafts,
  onChangeDraftCategory,
  onRemoveDraft,
}: HrAttachmentPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const categoryOptions = HR_ATTACHMENT_CATEGORIES.includes(selectedCategory)
    ? HR_ATTACHMENT_CATEGORIES
    : [selectedCategory, ...HR_ATTACHMENT_CATEGORIES];

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled || !e.dataTransfer.files?.length) return;
    await onFilesSelected(e.dataTransfer.files, selectedCategory, referencia.trim() || undefined);
  };

  return (
    <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFC] dark:bg-[#0D192D] p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F1F3F8]">
          {title}
        </span>
        <span className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
          Categoria selecionada:{' '}
          <strong className="text-[#8C6A12] dark:text-[#D4A437]">{selectedCategory}</strong>
        </span>
      </div>

      {/* Category & optional reference inputs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
          Tipo de documento *
          <select
            value={selectedCategory}
            onChange={(e) => onCategoryChange(e.target.value)}
            aria-label={selectAriaLabel}
            disabled={disabled}
            className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
          >
            {categoryOptions.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </label>

        {onReferenciaChange ? (
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Competência / Referência (opcional)
            <input
              type="text"
              value={referencia}
              onChange={(e) => onReferenciaChange(e.target.value)}
              placeholder="Ex.: 11/2026 ou Exercício 2026"
              disabled={disabled}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </label>
        ) : null}
      </div>

      {/* Quick category selectors */}
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Atalhos de tipo de documento">
        {HR_QUICK_DOC_TYPES.map((quickType) => {
          const active = selectedCategory === quickType;
          return (
            <button
              key={quickType}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onCategoryChange(quickType)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                active
                  ? 'border-[#0B1F40] dark:border-[#D4A437] bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                  : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#4B5A73] dark:text-[#B3BFD3] hover:border-[#8C6A12] dark:hover:border-[#D4A437]'
              }`}
            >
              {quickType}
            </button>
          );
        })}
      </div>

      {/* Dropzone & file selector button */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed p-3 flex flex-wrap items-center justify-between gap-3 transition ${
          dragging
            ? 'border-[#8C6A12] dark:border-[#D4A437] bg-[#FDF8EC] dark:bg-[#1D1B14]'
            : 'border-[#D5DCE8] dark:border-[#2A3B5B] bg-white dark:bg-[#111F36]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-[#F1F3F9] dark:bg-[#17263F] flex items-center justify-center shrink-0 text-[#8C6A12] dark:text-[#D4A437]">
            <Upload className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              Arraste arquivo(s) aqui para anexar em{' '}
              <span className="text-[#8C6A12] dark:text-[#D4A437]">{selectedCategory}</span>
            </div>
            <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
              PDF, imagens, planilhas Excel/CSV ou documentos Word
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold hover:opacity-95 transition cursor-pointer shrink-0 disabled:opacity-50"
        >
          <Paperclip className="h-3.5 w-3.5" />
          {buttonLabel}
        </button>

        <input
          ref={inputRef}
          type="file"
          multiple
          accept={accept}
          className="hidden"
          onChange={async (e) => {
            if (e.target.files?.length) {
              await onFilesSelected(
                e.target.files,
                selectedCategory,
                referencia.trim() || undefined,
              );
              e.target.value = '';
            }
          }}
        />
      </div>

      {/* Staged draft queue (used in multi-step modals) */}
      {drafts && drafts.length > 0 && (
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] divide-y divide-[#E0E4EC] dark:divide-[#22314D] text-xs">
          {drafts.map((item) => (
            <div
              key={item.id}
              className="px-3 py-2 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                  {item.file.name}
                </div>
                <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                  {formatFileSize(item.file.size)}
                  {item.referencia ? ` · Ref.: ${item.referencia}` : ''}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onChangeDraftCategory ? (
                  <select
                    value={item.categoria}
                    onChange={(e) => onChangeDraftCategory(item.id, e.target.value)}
                    aria-label={`Tipo de documento de ${item.file.name}`}
                    className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2 py-1 text-[11px] font-semibold"
                  >
                    {HR_ATTACHMENT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                    {item.categoria}
                  </span>
                )}

                {onRemoveDraft && (
                  <button
                    type="button"
                    onClick={() => onRemoveDraft(item.id)}
                    aria-label={`Remover ${item.file.name}`}
                    className="inline-flex items-center gap-1 text-[#B03A2E] dark:text-[#F07B6E] font-bold hover:underline cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remover
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
