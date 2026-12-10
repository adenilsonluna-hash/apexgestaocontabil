import { useEffect, useState } from 'react';
import { Check, Palette, ReceiptText, RotateCcw } from 'lucide-react';
import {
  COMMERCIAL_ACCENT_PRESETS,
  COMMERCIAL_DOCUMENT_MODEL_LIST,
  CommercialDocumentModelId,
  normalizeCustomAccentHex,
  resolveCommercialDocumentModel,
} from '../utils/receiptModels';
import { CommercialDocumentModelStudio } from './ReceiptModelPreviewCard';

interface ReceiptSettingsSectionProps {
  modelId: CommercialDocumentModelId;
  customAccentHex?: string;
  onChangeModel: (model: CommercialDocumentModelId) => void;
  onChangeCustomAccentHex: (hex?: string) => void;
  brandName: string;
  brandDoc?: string;
  brandAddress?: string;
  pixKey?: string;
  pixTypeLabel?: string;
  signerName: string;
  signerRole: string;
  manualSignatureUrl?: string;
  disabled?: boolean;
}

export function ReceiptSettingsSection({
  modelId,
  customAccentHex,
  onChangeModel,
  onChangeCustomAccentHex,
  brandName,
  brandDoc,
  brandAddress,
  pixKey,
  pixTypeLabel = 'CNPJ',
  signerName,
  signerRole,
  manualSignatureUrl,
  disabled = false,
}: ReceiptSettingsSectionProps) {
  const activeModel = resolveCommercialDocumentModel(modelId, 'padrao', customAccentHex);
  const normalizedCustom = normalizeCustomAccentHex(customAccentHex);
  const [hexDraft, setHexDraft] = useState(normalizedCustom || activeModel.accentHex);

  useEffect(() => {
    setHexDraft(normalizedCustom || activeModel.accentHex);
  }, [normalizedCustom, activeModel.accentHex]);

  const handleHexInputChange = (raw: string) => {
    setHexDraft(raw);
    const valid = normalizeCustomAccentHex(raw);
    if (valid) {
      onChangeCustomAccentHex(valid);
    }
  };

  return (
    <section
      id="settings-receipt-customization"
      data-testid="receipt-settings-section"
      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 sm:p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E0E4EC] dark:border-[#22314D] pb-3.5">
        <div className="flex items-start gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-[#FDF9EC] dark:bg-[#2A261C] border border-[#E5CFA0]/70 dark:border-[#D4A437]/30 text-[#8C6A12] dark:text-[#D4A437] flex items-center justify-center shrink-0">
            <ReceiptText className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Configurações de Recibos e Orçamentos
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
              Escolha entre os 5 modelos padronizados, personalize a cor dos elementos de destaque e confira o ajuste automático da assinatura manual ao fundo do modelo.
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4E2EA] dark:border-[#22314D] bg-[#F4F8FB] dark:bg-[#0D1A2E] px-2.5 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
          <span
            className="h-2.5 w-2.5 rounded-full border border-black/15"
            style={{ backgroundColor: activeModel.pageBgHex }}
          />
          <span>Fundo do modelo: {activeModel.pageBgHex}</span>
        </span>
      </div>

      {/* 5 Standardized Model Selector Cards */}
      <div className="space-y-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9EB0CC]">
          1. Escolha o modelo visual (5 estilos padronizados)
        </div>
        <div
          role="radiogroup"
          aria-label="Selecionar modelo padrão de recibo"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5"
        >
          {COMMERCIAL_DOCUMENT_MODEL_LIST.map((item) => {
            const resolvedPreview = resolveCommercialDocumentModel(item.id, 'padrao', customAccentHex);
            const selected = modelId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={disabled}
                data-testid={`settings-receipt-model-${item.id}`}
                onClick={() => onChangeModel(item.id)}
                className={`group text-left rounded-xl border p-3 transition cursor-pointer disabled:opacity-50 ${
                  selected
                    ? 'border-[#0B1F40] dark:border-[#D4A437] bg-[#F4F8FD] dark:bg-[#172844] ring-1 ring-[#0B1F40]/20 dark:ring-[#D4A437]/40'
                    : 'border-[#DCE5F2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0C192C] hover:border-[#0B1F40]/50 dark:hover:border-[#D4A437]/50'
                }`}
              >
                {/* Mini paper & accent preview bar */}
                <div
                  className="mb-2.5 h-8 rounded-lg border overflow-hidden flex flex-col justify-between"
                  style={{
                    backgroundColor: resolvedPreview.pageBgHex,
                    borderColor: resolvedPreview.borderHex,
                  }}
                >
                  <div className="flex h-2 w-full">
                    <div className="flex-1" style={{ backgroundColor: resolvedPreview.primaryHex }} />
                    <div className="w-7" style={{ backgroundColor: resolvedPreview.accentHex }} />
                  </div>
                  <div className="px-2 pb-1 flex items-center justify-between">
                    <span
                      className="h-1 w-8 rounded-full"
                      style={{ backgroundColor: resolvedPreview.primaryHex, opacity: 0.45 }}
                    />
                    <span
                      className="h-1.5 w-4 rounded-full"
                      style={{ backgroundColor: resolvedPreview.accentHex }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                    {item.label}
                  </span>
                  {selected && (
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]">
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[10px] leading-snug text-[#5A6A85] dark:text-[#9EB0CC] line-clamp-2">
                  {item.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Highlight Color Picker */}
      <div className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0D1A2E] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437] shrink-0" />
            <div>
              <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                2. Cor customizada dos elementos de destaque
              </div>
              <p className="text-[11px] text-[#4B5A73] dark:text-[#9EB0CC]">
                Aplica sua cor em faixas, títulos secundários, bordas de realce, ícone PIX e barra de totais.
              </p>
            </div>
          </div>

          {normalizedCustom && (
            <button
              type="button"
              disabled={disabled}
              data-testid="receipt-accent-reset-btn"
              onClick={() => onChangeCustomAccentHex(undefined)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] dark:border-[#2A3E61] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-[11px] font-bold text-[#475569] dark:text-[#CBD5E1] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              Restaurar cor padrão do modelo
            </button>
          )}
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] dark:border-[#2A3E61] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
              <input
                type="color"
                disabled={disabled}
                data-testid="receipt-accent-color-picker"
                aria-label="Seletor de cor customizado para destaques do recibo"
                value={normalizedCustom || activeModel.accentHex}
                onChange={(e) => onChangeCustomAccentHex(e.target.value)}
                className="h-6 w-8 rounded border-0 bg-transparent cursor-pointer p-0"
              />
              <span>Escolher cor</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              <span>HEX:</span>
              <input
                type="text"
                disabled={disabled}
                data-testid="receipt-accent-hex-input"
                aria-label="Código hexadecimal da cor de destaque"
                value={hexDraft}
                onChange={(e) => handleHexInputChange(e.target.value)}
                maxLength={7}
                placeholder="#0F766E"
                className="w-24 rounded-lg border border-[#CBD5E1] dark:border-[#2A3E61] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num font-bold uppercase text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {COMMERCIAL_ACCENT_PRESETS.map((preset) => {
              const isSelected = normalizedCustom === preset.hex;
              return (
                <button
                  key={preset.hex}
                  type="button"
                  disabled={disabled}
                  title={`${preset.label} (${preset.hex})`}
                  aria-label={`Usar cor ${preset.label}`}
                  data-testid={`receipt-accent-preset-${preset.hex.slice(1).toLowerCase()}`}
                  onClick={() => onChangeCustomAccentHex(preset.hex)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-bold transition cursor-pointer disabled:opacity-50 ${
                    isSelected
                      ? 'border-[#0B1F40] dark:border-[#D4A437] bg-white dark:bg-[#172844] text-[#0B1F40] dark:text-white shadow-xs'
                      : 'border-[#DCE5F2] dark:border-[#22314D] bg-white/80 dark:bg-[#111F36] text-[#4B5A73] dark:text-[#B3BFD3] hover:border-[#0B1F40]/40'
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-full border border-black/15 shrink-0"
                    style={{ backgroundColor: preset.hex }}
                  />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Receipt Preview with Dynamic Signature Background Matching */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9EB0CC]">
          <span>3. Pré-visualização ao vivo (assinatura ajustada ao fundo do modelo)</span>
          <span className="font-normal normal-case text-[#5A6A85] dark:text-[#94A3B8]">
            Bordas excedentes removidas e assinatura centralizada automaticamente
          </span>
        </div>

        <CommercialDocumentModelStudio
          documentType="recibo"
          modelId={modelId}
          onChangeModel={onChangeModel}
          customAccentHex={normalizedCustom}
          hideModelSelector
          brandName={brandName}
          brandDoc={brandDoc}
          brandAddress={brandAddress}
          pixKey={pixKey}
          pixTypeLabel={pixTypeLabel}
          signerName={signerName}
          signerRole={signerRole}
          manualSignatureUrl={manualSignatureUrl}
        />
      </div>
    </section>
  );
}
