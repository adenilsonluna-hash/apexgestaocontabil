import { CheckCircle2, Loader2, Phone, Search, Smartphone, XCircle } from 'lucide-react';
import {
  DocumentKind,
  formatBrPhone,
  formatDocumentByType,
  getDocumentInputConfig,
  getPhoneInputConfig,
  isValidBrPhone,
  onlyDigits,
  validateDocumentByType,
} from '../utils/brDocuments';

interface TypedDocumentInputProps {
  value: string;
  onChange: (formattedValue: string) => void;
  docType: DocumentKind;
  onDocTypeChange?: (nextType: DocumentKind) => void;
  allowedTypes?: DocumentKind[];
  label?: string;
  required?: boolean;
  compact?: boolean;
  inputBgClass?: string;
  showValidation?: boolean;
  onLookupRfb?: () => void;
  lookupLoading?: boolean;
  lookupLabel?: string;
  disabled?: boolean;
}

const DOC_TYPE_LABELS: Record<DocumentKind, string> = {
  cnpj: 'CNPJ',
  cpf: 'CPF',
  outro: 'Outro',
};

export function TypedDocumentInput({
  value,
  onChange,
  docType,
  onDocTypeChange,
  allowedTypes = ['cnpj', 'cpf'],
  label,
  required = false,
  compact = false,
  inputBgClass = 'bg-[#F4F6FA] dark:bg-[#0A1424]',
  showValidation = true,
  onLookupRfb,
  lookupLoading = false,
  lookupLabel,
  disabled = false,
}: TypedDocumentInputProps) {
  const cfg = getDocumentInputConfig(docType);
  const validation = validateDocumentByType(value, docType);
  const resolvedLabel = label || cfg.label;
  const canLookup =
    Boolean(onLookupRfb) &&
    (docType === 'cnpj' || docType === 'cpf') &&
    !lookupLoading &&
    !disabled;

  const handleTypeSelect = (nextType: DocumentKind) => {
    if (!onDocTypeChange || nextType === docType) return;
    onDocTypeChange(nextType);
    if (value) {
      onChange(formatDocumentByType(value, nextType));
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
          {resolvedLabel}
          {required ? ' *' : ''}
        </span>
        {onDocTypeChange && allowedTypes.length > 1 && (
          <div
            role="group"
            aria-label={`Tipo de documento (${resolvedLabel})`}
            className="inline-flex rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#0D192D] p-0.5"
          >
            {allowedTypes.map((typeOpt) => {
              const active = docType === typeOpt;
              return (
                <button
                  key={typeOpt}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => handleTypeSelect(typeOpt)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold transition cursor-pointer ${
                    active
                      ? 'bg-[#0B1F40] text-white dark:bg-[#10B981] dark:text-[#041A13]'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  {DOC_TYPE_LABELS[typeOpt]}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-stretch gap-1.5">
        <div className="relative flex-1 min-w-0">
          <input
            type="text"
            aria-label={resolvedLabel}
            required={required}
            disabled={disabled}
            inputMode={cfg.inputMode}
            maxLength={cfg.maxLength}
            placeholder={cfg.placeholder}
            value={value}
            onChange={(e) => onChange(formatDocumentByType(e.target.value, docType))}
            className={`w-full rounded-xl border ${
              validation.status === 'invalid'
                ? 'border-[#B03A2E] dark:border-[#F07B6E]'
                : validation.status === 'valid'
                  ? 'border-[#0E7A4F]/60 dark:border-[#10B981]/60'
                  : 'border-[#E0E4EC] dark:border-[#22314D]'
            } ${inputBgClass} ${
              compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-sm'
            } pr-7 font-mono-num font-normal text-[#0B1F40] dark:text-[#F1F3F8] focus:outline-none focus:ring-2 focus:ring-[#10B981]/40`}
          />
          {showValidation && validation.status === 'valid' && (
            <CheckCircle2
              aria-label={validation.message}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#0E7A4F] dark:text-[#34D399]"
            />
          )}
          {showValidation && validation.status === 'invalid' && (
            <XCircle
              aria-label={validation.message}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#B03A2E] dark:text-[#F07B6E]"
            />
          )}
        </div>

        {onLookupRfb && (docType === 'cnpj' || docType === 'cpf') && (
          <button
            type="button"
            disabled={!canLookup}
            onClick={onLookupRfb}
            title={
              docType === 'cnpj'
                ? 'Consultar dados atualizados do CNPJ na Receita Federal'
                : 'Validar CPF na Receita Federal e buscar cadastro'
            }
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1F40] via-[#0F3558] to-[#0E7A4F] text-white font-bold hover:brightness-110 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
              compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
            }`}
          >
            {lookupLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
            <span>
              {lookupLabel || (docType === 'cnpj' ? 'Consultar RFB' : 'Validar RFB')}
            </span>
          </button>
        )}
      </div>

      {showValidation && validation.status !== 'empty' && (
        <div
          className={`text-[11px] font-semibold flex items-center justify-between gap-2 ${
            validation.status === 'valid'
              ? 'text-[#0E7A4F] dark:text-[#34D399]'
              : validation.status === 'invalid'
                ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                : 'text-[#4B5A73] dark:text-[#94A3B8]'
          }`}
        >
          <span>{validation.message}</span>
          {cfg.expectedDigits > 0 && (
            <span className="font-mono-num text-[10px] opacity-80">
              {onlyDigits(value).length}/{cfg.expectedDigits}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

interface TypedPhoneInputProps {
  value: string;
  onChange: (formattedValue: string) => void;
  phoneKind: 'celular' | 'fixo';
  onPhoneKindChange?: (nextKind: 'celular' | 'fixo') => void;
  label?: string;
  required?: boolean;
  compact?: boolean;
  inputBgClass?: string;
  disabled?: boolean;
}

export function TypedPhoneInput({
  value,
  onChange,
  phoneKind,
  onPhoneKindChange,
  label,
  required = false,
  compact = false,
  inputBgClass = 'bg-[#F4F6FA] dark:bg-[#0A1424]',
  disabled = false,
}: TypedPhoneInputProps) {
  const cfg = getPhoneInputConfig(phoneKind);
  const digits = onlyDigits(value);
  const isComplete = isValidBrPhone(value, phoneKind);
  const resolvedLabel = label || cfg.label;

  const handleKindChange = (nextKind: 'celular' | 'fixo') => {
    if (!onPhoneKindChange || nextKind === phoneKind) return;
    onPhoneKindChange(nextKind);
    if (value) {
      onChange(formatBrPhone(value, nextKind));
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
          {resolvedLabel}
          {required ? ' *' : ''}
        </span>
        {onPhoneKindChange && (
          <div
            role="group"
            aria-label={`Tipo de telefone (${resolvedLabel})`}
            className="inline-flex rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#0D192D] p-0.5"
          >
            <button
              type="button"
              disabled={disabled}
              aria-pressed={phoneKind === 'celular'}
              onClick={() => handleKindChange('celular')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold transition cursor-pointer ${
                phoneKind === 'celular'
                  ? 'bg-[#0B1F40] text-white dark:bg-[#10B981] dark:text-[#041A13]'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              <Smartphone className="h-2.5 w-2.5" />
              Celular
            </button>
            <button
              type="button"
              disabled={disabled}
              aria-pressed={phoneKind === 'fixo'}
              onClick={() => handleKindChange('fixo')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold transition cursor-pointer ${
                phoneKind === 'fixo'
                  ? 'bg-[#0B1F40] text-white dark:bg-[#10B981] dark:text-[#041A13]'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              <Phone className="h-2.5 w-2.5" />
              Fixo
            </button>
          </div>
        )}
      </div>

      <div className="relative">
        <input
          type="tel"
          aria-label={resolvedLabel}
          required={required}
          disabled={disabled}
          inputMode={cfg.inputMode}
          maxLength={cfg.maxLength}
          placeholder={cfg.placeholder}
          value={value}
          onChange={(e) => onChange(formatBrPhone(e.target.value, phoneKind))}
          className={`w-full rounded-xl border ${
            digits.length > 0 && isComplete
              ? 'border-[#0E7A4F]/60 dark:border-[#10B981]/60'
              : 'border-[#E0E4EC] dark:border-[#22314D]'
          } ${inputBgClass} ${
            compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-sm'
          } pr-7 font-mono-num font-normal text-[#0B1F40] dark:text-[#F1F3F8] focus:outline-none focus:ring-2 focus:ring-[#10B981]/40`}
        />
        {digits.length > 0 && isComplete && (
          <CheckCircle2
            aria-label="Telefone válido"
            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#0E7A4F] dark:text-[#34D399]"
          />
        )}
      </div>

      {digits.length > 0 && !isComplete && (
        <div className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#94A3B8] flex items-center justify-between">
          <span>
            {phoneKind === 'celular'
              ? 'Formato celular com DDD (11 dígitos)'
              : 'Formato telefone fixo com DDD (10 dígitos)'}
          </span>
          <span className="font-mono-num text-[10px]">
            {digits.length}/{cfg.expectedDigits}
          </span>
        </div>
      )}
    </div>
  );
}
