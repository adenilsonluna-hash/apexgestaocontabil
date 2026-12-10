import { RotateCcw } from 'lucide-react';
import { brl, dateExtended, formatDate } from '../utils/format';
import { useMatchedSignatureUrl } from '../hooks/useMatchedSignatureUrl';
import {
  COMMERCIAL_ACCENT_PRESETS,
  COMMERCIAL_DOCUMENT_MODEL_LIST,
  CommercialDocumentModelId,
  normalizeCustomAccentHex,
  numberToPtBrCurrencyWords,
  resolveCommercialDocumentModel,
} from '../utils/receiptModels';

export interface CommercialDocumentModelStudioProps {
  documentType: 'recibo' | 'orcamento';
  modelId: CommercialDocumentModelId;
  onChangeModel: (model: CommercialDocumentModelId) => void;
  customAccentHex?: string;
  onChangeCustomAccentHex?: (hex?: string) => void;
  hideModelSelector?: boolean;
  brandName: string;
  brandDoc?: string;
  brandAddress?: string;
  brandPhone?: string;
  pixKey?: string;
  pixTypeLabel?: string;
  signerName: string;
  signerRole: string;
  manualSignatureUrl?: string;
  sampleNumber?: string;
  sampleClientName?: string;
  sampleDescription?: string;
  sampleAmount?: number;
  sampleDateIso?: string;
  sampleValidUntilIso?: string;
}

export function CommercialDocumentModelStudio({
  documentType,
  modelId,
  onChangeModel,
  customAccentHex,
  onChangeCustomAccentHex,
  hideModelSelector = false,
  brandName,
  brandDoc,
  brandAddress,
  pixKey,
  pixTypeLabel = 'CNPJ',
  signerName,
  signerRole,
  manualSignatureUrl,
  sampleNumber,
  sampleClientName = 'EMPRESA MODELO LTDA',
  sampleDescription = 'Honorários contábeis e assessoria empresarial mensal',
  sampleAmount = 650,
  sampleDateIso = new Date().toISOString().slice(0, 10),
  sampleValidUntilIso,
}: CommercialDocumentModelStudioProps) {
  const model = resolveCommercialDocumentModel(modelId, 'padrao', customAccentHex);
  const activeAccentHex = normalizeCustomAccentHex(customAccentHex);
  const matchedSignatureUrl = useMatchedSignatureUrl(manualSignatureUrl, model.pageBg);
  const isQuote = documentType === 'orcamento';
  const docTitle = isQuote ? 'ORÇAMENTO' : 'RECIBO';
  const numLabel = isQuote ? 'Nº DO ORÇAMENTO' : 'Nº DO RECIBO';
  const resolvedNumber = sampleNumber || (isQuote ? 'ORC-2026-0001' : '0001/2026');
  const dateShort = formatDate(sampleDateIso);
  const dateExt = dateExtended(sampleDateIso);
  const amountText = brl(sampleAmount).replace(/\u00a0/g, ' ');
  const amountWords = numberToPtBrCurrencyWords(sampleAmount);
  const cardRadiusClass =
    model.cardStyle === 'classic_ruled' ? 'rounded-[3px]' : 'rounded-lg';

  const cardHeaderStyle = (side: 'primary' | 'secondary') => {
    if (model.cardStyle === 'colored_header') {
      return {
        backgroundColor: side === 'primary' ? model.primaryHex : model.accentHex,
        color: '#FFFFFF',
      };
    }
    if (model.cardStyle === 'executive_framed') {
      return {
        backgroundColor: model.primaryHex,
        color: side === 'secondary' ? '#F5E0A6' : '#FFFFFF',
        borderBottom: `2px solid ${model.accentHex}`,
      };
    }
    if (model.cardStyle === 'soft_header') {
      return {
        backgroundColor: model.softSurfaceHex,
        color: side === 'secondary' ? model.accentHex : model.primaryHex,
        borderBottom: `1px solid ${model.borderHex}`,
      };
    }
    if (model.cardStyle === 'classic_ruled') {
      return {
        backgroundColor: model.softSurfaceHex,
        color: model.primaryHex,
        borderBottom: `2px double ${model.accentHex}`,
      };
    }
    return {
      backgroundColor: '#FFFFFF',
      color: model.primaryHex,
      borderBottom: `1px solid ${model.ruleStrongHex}`,
    };
  };

  return (
    <div
      data-testid={isQuote ? 'quote-model-studio' : 'receipt-model-studio'}
      className="rounded-2xl border border-[#D4E2EA] dark:border-[#183345] bg-white/95 dark:bg-[#0C1D2E]/92 p-4 space-y-4 shadow-[0_6px_22px_-16px_rgba(7,27,45,0.28)]"
    >
      {/* Unified 5-Model Standardized Selector Bar */}
      {!hideModelSelector && (
        <div className="space-y-3">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="min-w-0">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F1F3F8]">
                {isQuote ? 'Modelo Padrão do Orçamento (5 estilos)' : 'Modelo Padrão do Recibo (5 estilos)'}
              </h4>
              <p className="text-[11px] text-[#4B5A73] dark:text-[#9EB0CC] mt-0.5">
                {model.description}
              </p>
            </div>

            <div
              role="radiogroup"
              aria-label={isQuote ? 'Modelo visual do orçamento' : 'Modelo visual do recibo'}
              className="inline-flex flex-wrap items-center rounded-xl border border-[#D4E2EA] dark:border-[#22314D] bg-[#F3F8FA] dark:bg-[#07131E] p-1 gap-1"
            >
              {COMMERCIAL_DOCUMENT_MODEL_LIST.map((m) => {
                const active = modelId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={`${documentType}-model-${m.id}`}
                    onClick={() => onChangeModel(m.id)}
                    title={m.description}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#0B1F40] text-white dark:bg-[#D4A437] dark:text-[#1A1305] shadow-xs'
                        : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0 border"
                      style={{
                        backgroundColor: m.isWhiteEconomy ? '#FFFFFF' : m.primaryHex,
                        borderColor: m.isWhiteEconomy
                          ? '#64748B'
                          : active
                            ? 'rgba(255,255,255,0.65)'
                            : 'rgba(15,23,42,0.2)',
                      }}
                    />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {onChangeCustomAccentHex && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E0E7F0] dark:border-[#1E334D] bg-[#F8FAFC] dark:bg-[#081523] px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-2 text-[11px] font-bold text-[#0B1F40] dark:text-[#E2E8F0] cursor-pointer">
                  <span>Cor de destaque:</span>
                  <input
                    type="color"
                    data-testid={`${documentType}-accent-color-picker`}
                    aria-label="Selecionar cor de destaque personalizada"
                    value={activeAccentHex || model.accentHex}
                    onChange={(e) => onChangeCustomAccentHex(e.target.value)}
                    className="h-6 w-8 rounded border border-[#CBD5E1] dark:border-[#334155] bg-transparent cursor-pointer p-0.5"
                  />
                </label>
                <span className="font-mono-num text-[11px] font-bold text-[#475569] dark:text-[#94A3B8]">
                  {activeAccentHex || `${model.accentHex} (padrão)`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {COMMERCIAL_ACCENT_PRESETS.slice(0, 6).map((preset) => {
                  const selected = activeAccentHex === preset.hex;
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      title={preset.label}
                      aria-label={`Aplicar cor ${preset.label}`}
                      onClick={() => onChangeCustomAccentHex(preset.hex)}
                      className={`h-5 w-5 rounded-full border transition cursor-pointer ${
                        selected
                          ? 'ring-2 ring-offset-1 ring-[#0B1F40] dark:ring-[#D4A437] scale-110'
                          : 'border-black/15 hover:scale-110'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  );
                })}
                {activeAccentHex && (
                  <button
                    type="button"
                    onClick={() => onChangeCustomAccentHex(undefined)}
                    className="ml-1 inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] dark:border-[#2A3E61] bg-white dark:bg-[#111F36] px-2 py-1 text-[10px] font-bold text-[#475569] dark:text-[#CBD5E1] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Padrão
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Live Proportional Paper Preview (Unified Recibo or Orçamento — zero tear-off/OS) */}
      <div
        data-testid={`${documentType}-live-preview`}
        data-model={model.id}
        className="relative overflow-hidden rounded-xl border text-[#0F172A] shadow-sm"
        style={{ borderColor: model.borderHex, backgroundColor: model.pageBgHex }}
      >
        {/* Top Accent Treatment */}
        {model.headerStyle === 'clean_band' && (
          <div className="flex h-1.5 w-full">
            <div className="flex-1" style={{ backgroundColor: model.primaryHex }} />
            <div className="w-28" style={{ backgroundColor: model.accentHex }} />
          </div>
        )}
        {model.headerStyle === 'double_rule' && (
          <div className="px-5 pt-2.5 space-y-0.5">
            <div className="h-[2.5px] w-full" style={{ backgroundColor: model.primaryHex }} />
            <div className="h-[1px] w-full" style={{ backgroundColor: model.accentHex }} />
          </div>
        )}
        {model.headerStyle === 'vibrant_ribbon' && (
          <div>
            <div className="h-2 w-full" style={{ backgroundColor: model.primaryHex }} />
            <div className="h-1 w-full" style={{ backgroundColor: model.accentHex }} />
          </div>
        )}
        {model.headerStyle === 'executive_gold' && (
          <div>
            <div className="h-2 w-full" style={{ backgroundColor: model.primaryHex }} />
            <div className="h-1 w-full" style={{ backgroundColor: model.accentHex }} />
          </div>
        )}

        {/* Header Row */}
        <div
          className="px-5 py-3.5 grid grid-cols-1 md:grid-cols-12 gap-4 items-center border-b"
          style={{
            backgroundColor:
              model.headerStyle === 'vibrant_ribbon' ? model.softSurfaceHex : model.pageBgHex,
            borderColor: model.ruleStrongHex,
          }}
        >
          <div className="md:col-span-7 md:pr-4 md:border-r" style={{ borderColor: model.borderHex }}>
            <div
              className="text-sm font-black uppercase tracking-tight truncate"
              style={{ color: model.primaryHex }}
            >
              {brandName}
            </div>
            <div className="mt-1 h-[1px] w-16" style={{ backgroundColor: model.isWhiteEconomy ? model.borderHex : model.accentHex }} />
            <div className="mt-1 text-[10px] italic text-[#64748B] truncate">
              {isQuote ? 'Proposta Comercial Padronizada' : 'Comprovante de Quitação e Serviços'}
            </div>
          </div>

          <div className="md:col-span-5 space-y-2 text-center">
            <div
              className="text-base font-black tracking-wide leading-none"
              style={{ color: model.primaryHex }}
            >
              {docTitle}
            </div>
            {model.headerStyle === 'executive_gold' && (
              <div className="flex items-center justify-center gap-2">
                <span className="h-[1px] w-10" style={{ backgroundColor: model.accentHex }} />
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: model.accentHex }} />
                <span className="h-[1px] w-10" style={{ backgroundColor: model.accentHex }} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div
                className={`${cardRadiusClass} border bg-white px-2 py-1`}
                style={{
                  borderColor:
                    model.headerStyle === 'executive_gold' ? model.accentHex : model.borderHex,
                }}
              >
                <div className="text-[8px] font-bold uppercase text-[#64748B]">{numLabel}</div>
                <div
                  className="text-[11px] font-extrabold font-mono-num truncate"
                  style={{ color: model.primaryHex }}
                >
                  {resolvedNumber}
                </div>
              </div>
              <div
                className={`${cardRadiusClass} border bg-white px-2 py-1`}
                style={{
                  borderColor:
                    model.headerStyle === 'executive_gold' ? model.accentHex : model.borderHex,
                }}
              >
                <div className="text-[8px] font-bold uppercase text-[#64748B]">DATA DE EMISSÃO</div>
                <div
                  className="text-[11px] font-extrabold font-mono-num truncate"
                  style={{ color: model.primaryHex }}
                >
                  {dateShort}
                </div>
              </div>
            </div>
            {isQuote && sampleValidUntilIso && (
              <div
                className={`${cardRadiusClass} border px-2 py-1 text-[9.5px] font-bold`}
                style={{
                  backgroundColor: model.isWhiteEconomy ? '#FFFFFF' : model.softSurfaceHex,
                  borderColor:
                    model.headerStyle === 'executive_gold' ? model.accentHex : model.borderHex,
                  color: model.primaryHex,
                }}
              >
                VALIDADE ATÉ {formatDate(sampleValidUntilIso)}
              </div>
            )}
          </div>
        </div>

        {/* Body Content */}
        <div className="p-5 space-y-3.5">
          {/* Two-Column Integrated Party Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-[11px]">
            <div
              className={`${cardRadiusClass} border overflow-hidden bg-white`}
              style={{ borderColor: model.borderHex }}
            >
              <div
                className="px-3 py-1.5 text-[9.5px] font-extrabold uppercase tracking-wide"
                style={cardHeaderStyle('primary')}
              >
                Prestador de Serviço
              </div>
              <div className="p-3 space-y-0.5">
                <div className="font-bold uppercase truncate" style={{ color: model.primaryHex }}>
                  {brandName}
                </div>
                {brandDoc && <div className="text-[10px] text-[#334155]">CPF/CNPJ: {brandDoc}</div>}
                {brandAddress && (
                  <div className="text-[10px] text-[#475569] truncate">{brandAddress}</div>
                )}
              </div>
            </div>

            <div
              className={`${cardRadiusClass} border overflow-hidden bg-white`}
              style={{
                borderColor:
                  model.cardStyle === 'executive_framed' ? model.accentHex : model.borderHex,
              }}
            >
              <div
                className="px-3 py-1.5 text-[9.5px] font-extrabold uppercase tracking-wide"
                style={cardHeaderStyle('secondary')}
              >
                {isQuote ? 'Cliente / Destinatário' : 'Recebemos de'}
              </div>
              <div className="p-3 space-y-0.5">
                <div className="font-bold uppercase truncate" style={{ color: model.primaryHex }}>
                  {sampleClientName}
                </div>
                <div className="text-[10px] text-[#475569] truncate">
                  Dados cadastrais e endereço preenchidos automaticamente
                </div>
              </div>
            </div>
          </div>

          {/* Service Table + Total Geral */}
          <div
            className={`${cardRadiusClass} border overflow-hidden`}
            style={{ borderColor: model.borderHex }}
          >
            <div
              className="grid grid-cols-12 px-3 py-2 text-[9.5px] font-extrabold uppercase tracking-wide"
              style={
                model.tableHeaderFilled
                  ? { backgroundColor: model.primaryHex, color: '#FFFFFF' }
                  : {
                      backgroundColor: model.isWhiteEconomy ? '#FFFFFF' : model.softSurfaceHex,
                      color: model.primaryHex,
                      borderBottom: `1px solid ${model.ruleStrongHex}`,
                    }
              }
            >
              <div className="col-span-1 text-center">#</div>
              <div className={isQuote ? 'col-span-6' : 'col-span-8'}>
                {isQuote ? 'Discriminação dos Serviços' : 'Referente ao(s) Serviço(s) Prestado(s)'}
              </div>
              {isQuote && <div className="col-span-2 text-center">Qtd / Unit.</div>}
              <div
                className="col-span-3 text-right"
                style={{
                  color: model.tableHeaderFilled
                    ? model.id === 'executivo'
                      ? '#F5E0A6'
                      : '#FFFFFF'
                    : model.isWhiteEconomy
                      ? model.primaryHex
                      : model.accentHex,
                }}
              >
                {isQuote ? 'Subtotal (R$)' : 'Valor (R$)'}
              </div>
            </div>

            <div className="grid grid-cols-12 items-center px-3 py-2.5 text-[11px] bg-white">
              <div
                className="col-span-1 text-center font-bold font-mono-num"
                style={{ color: model.primaryHex }}
              >
                01
              </div>
              <div className={`${isQuote ? 'col-span-6' : 'col-span-8'} pr-2 font-semibold text-[#0F172A] truncate`}>
                {sampleDescription}
              </div>
              {isQuote && (
                <div className="col-span-2 text-center text-[10px] font-mono-num text-[#475569]">
                  1 × {amountText}
                </div>
              )}
              <div
                className="col-span-3 text-right font-extrabold font-mono-num"
                style={{ color: model.primaryHex }}
              >
                {amountText}
              </div>
            </div>

            <div
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t"
              style={{
                backgroundColor: model.totalBgHex,
                borderColor: model.id === 'executivo' ? model.accentHex : model.ruleStrongHex,
                color: model.totalBarFilled ? '#FFFFFF' : model.primaryHex,
              }}
            >
              <span
                className="text-[10px] italic truncate"
                style={{
                  color: model.totalBarFilled ? 'rgba(255,255,255,0.85)' : model.mutedHex,
                }}
              >
                {isQuote ? 'Proposta sujeita às condições abaixo.' : `Por extenso: ${amountWords}.`}
              </span>
              <div className="flex items-center gap-3">
                <span className="text-[10px] font-extrabold uppercase tracking-wide">
                  {isQuote ? 'Total Geral da Proposta' : 'Total Geral'}
                </span>
                <span className="text-sm font-black font-mono-num">{amountText}</span>
              </div>
            </div>
          </div>

          {/* Payment & Observations + Spacious Centered Signature */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-[10.5px]">
            <div
              className={`${cardRadiusClass} border overflow-hidden bg-white`}
              style={{ borderColor: model.borderHex }}
            >
              <div
                className="px-3 py-1 text-[9px] font-extrabold uppercase tracking-wide"
                style={cardHeaderStyle('primary')}
              >
                Forma de Pagamento
              </div>
              <div className="px-3 py-2 flex items-center gap-2">
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
                  <polygon points="12,2 16,6 12,10 8,6" fill={model.pixAccentHex} />
                  <polygon points="12,14 16,18 12,22 8,18" fill={model.pixAccentHex} />
                  <polygon points="6,8 10,12 6,16 2,12" fill={model.pixAccentHex} />
                  <polygon points="18,8 22,12 18,16 14,12" fill={model.pixAccentHex} />
                </svg>
                <span className="font-bold truncate" style={{ color: model.primaryHex }}>
                  PIX ({pixTypeLabel}):{' '}
                  <span className="font-mono-num font-semibold text-[#1E293B]">
                    {pixKey || brandDoc || 'Configurada no cadastro'}
                  </span>
                </span>
              </div>
            </div>

            <div
              className={`${cardRadiusClass} border overflow-hidden bg-white`}
              style={{
                borderColor:
                  model.cardStyle === 'executive_framed' ? model.accentHex : model.borderHex,
              }}
            >
              <div
                className="px-3 py-1 text-[9px] font-extrabold uppercase tracking-wide"
                style={cardHeaderStyle('secondary')}
              >
                {isQuote ? 'Condições e Observações' : 'Observações e Quitação'}
              </div>
              <div className="px-3 py-2 text-[10px] text-[#334155] truncate">
                {isQuote
                  ? 'Serviços iniciados após confirmação da aprovação e pagamento acordado.'
                  : 'Firmamos o presente recibo dando plena e irrevogável quitação.'}
              </div>
            </div>
          </div>

          {/* Spacious Centered Borderless Signature Block */}
          <div
            data-testid={`${documentType}-preview-signature-zone`}
            className="pt-3 pb-1 flex flex-col items-center justify-center text-center"
          >
            <div className="text-[10.5px] text-[#334155]">{dateExt}.</div>
            <div className="h-16 w-full flex items-end justify-center pt-5 pb-1">
              {matchedSignatureUrl ? (
                <img
                  src={matchedSignatureUrl}
                  alt="Assinatura manual centralizada"
                  className="max-h-11 max-w-[180px] object-contain mx-auto border-0 shadow-none bg-transparent"
                />
              ) : (
                <span className="text-[10px] italic text-[#94A3B8] select-none">
                  (Espaço ampliado entre data e assinatura · fundo combinado ao modelo)
                </span>
              )}
            </div>
            <div className="w-60 border-t pt-1" style={{ borderColor: model.primaryHex }}>
              <div className="text-[11px] font-bold truncate" style={{ color: model.primaryHex }}>
                {signerName}
              </div>
              <div className="text-[9.5px] text-[#64748B] truncate">{signerRole}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
