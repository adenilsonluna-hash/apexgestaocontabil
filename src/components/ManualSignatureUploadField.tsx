import { ChangeEvent, useId, useState } from 'react';
import { PenTool, Trash2, Upload } from 'lucide-react';
import { readImageFileAsPngDataUrl } from '../utils/documentSignaturePipeline';
import { useMatchedSignatureUrl } from '../hooks/useMatchedSignatureUrl';
import { useConfirmAction } from './ConfirmDialogContext';

interface ManualSignatureUploadFieldProps {
  value?: string;
  signerName?: string;
  onChange: (next: { imageUrl?: string; signerName?: string }) => void;
  title?: string;
  subtitle?: string;
  placeholderSignerName?: string;
  disabled?: boolean;
  compact?: boolean;
  testIdPrefix?: string;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

export function ManualSignatureUploadField({
  value,
  signerName,
  onChange,
  title = 'Assinatura manual (imagem)',
  subtitle = 'Envie uma imagem da assinatura (PNG com fundo transparente ou JPG) para assinar recibos, orçamentos, contratos e declarações.',
  placeholderSignerName = 'Ex.: Maria Oliveira — Sócia Administradora',
  disabled = false,
  compact = false,
  testIdPrefix = 'manual-signature',
  onNotify,
}: ManualSignatureUploadFieldProps) {
  const { confirmDelete } = useConfirmAction();
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const matchedPreviewUrl = useMatchedSignatureUrl(value, [255, 255, 255]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify?.('Selecione um arquivo de imagem válido (PNG, JPG ou WebP).');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      onNotify?.('A imagem da assinatura deve ter no máximo 4 MB.');
      return;
    }
    setUploading(true);
    try {
      const pngDataUrl = await readImageFileAsPngDataUrl(file);
      onChange({ imageUrl: pngDataUrl, signerName });
      onNotify?.('Imagem da assinatura manual carregada com sucesso.', true);
    } catch (err) {
      onNotify?.(
        err instanceof Error
          ? err.message
          : 'Não foi possível processar a imagem da assinatura.',
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      data-testid={`${testIdPrefix}-box`}
      className={`rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0D1A2E] ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-[#EEF4FB] dark:bg-[#17263F] border border-[#D4E2EA] dark:border-[#22314D] text-[#0B1F40] dark:text-[#D4A437] flex items-center justify-center shrink-0 mt-0.5">
            <PenTool className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              {title}
            </div>
            <p className="text-[11px] text-[#4B5A73] dark:text-[#9EB0CC] leading-relaxed">
              {subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <label
            htmlFor={inputId}
            data-testid={`${testIdPrefix}-upload-btn`}
            className={`inline-flex items-center gap-1.5 rounded-lg border border-[#0B1F40]/20 dark:border-[#D4A437]/40 bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] dark:hover:border-[#D4A437] transition ${
              disabled || uploading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{uploading ? 'Carregando...' : value ? 'Trocar imagem' : 'Subir assinatura'}</span>
            <input
              id={inputId}
              data-testid={`${testIdPrefix}-file-input`}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={disabled || uploading}
              onChange={handleFileChange}
              className="sr-only"
            />
          </label>

          {value && (
            <button
              type="button"
              disabled={disabled}
              data-testid={`${testIdPrefix}-remove-btn`}
              onClick={async () => {
                const confirmed = await confirmDelete({
                  entityKind: 'assinatura manual',
                  entityName: signerName?.trim() || 'imagem cadastrada',
                  verb: 'remover',
                });
                if (confirmed) onChange({ imageUrl: undefined, signerName });
              }}
              aria-label="Remover imagem da assinatura manual"
              className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2 py-1.5 text-[11px] font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:border-[#B03A2E] cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Remover</span>
            </button>
          )}
        </div>
      </div>

      {value ? (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
          <div className="sm:col-span-5 rounded-xl bg-white px-4 py-3 flex flex-col items-center justify-center min-h-[104px] shadow-[inset_0_0_0_1px_rgba(203,213,225,0.55)]">
            <div className="text-[9px] text-[#64748B] tracking-wide mb-3">
              Cidade, 03 de dezembro de 2026.
            </div>
            <div className="w-full flex items-end justify-center min-h-[44px] pb-0.5">
              <img
                src={matchedPreviewUrl || value}
                alt="Pré-visualização da assinatura manual"
                data-testid={`${testIdPrefix}-preview`}
                className="max-h-12 max-w-[160px] object-contain mx-auto border-0 shadow-none bg-transparent mix-blend-multiply select-none"
              />
            </div>
            <div className="w-[84%] border-t border-[#1E293B]/65 pt-1 text-center text-[10px] font-bold text-[#0F172A] truncate">
              {signerName?.trim() || 'Assinatura cadastrada'}
            </div>
            <div className="text-[9px] text-[#64748B] mt-0.5">
              Centralizada · Sem borda no PDF
            </div>
          </div>

          <label className="sm:col-span-7 block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Nome / Cargo exibido sob a assinatura (opcional)
            <input
              type="text"
              disabled={disabled}
              data-testid={`${testIdPrefix}-signer-input`}
              value={signerName || ''}
              onChange={(e) => onChange({ imageUrl: value, signerName: e.target.value })}
              placeholder={placeholderSignerName}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
            />
            <span className="mt-1.5 block text-[10px] font-normal text-[#5A6A85] dark:text-[#94A3B8]">
              O fundo da assinatura é ajustado automaticamente para a mesma cor do fundo do recibo e demais documentos.
            </span>
          </label>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-[#CBD5E1] dark:border-[#293C5C] bg-white/70 dark:bg-[#0A1424]/60 px-3 py-2.5 text-[11px] text-[#5A6A85] dark:text-[#94A3B8]">
          Nenhuma assinatura manual enviada para este cadastro. Clique em <strong>Subir assinatura</strong> para cadastrar a imagem (o fundo é ajustado automaticamente à cor do recibo).
        </div>
      )}
    </div>
  );
}
