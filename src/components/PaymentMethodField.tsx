import { KeyRound, CheckCircle2, AlertCircle, Save } from 'lucide-react';
import { Client, PixKeyType, ProviderConfig } from '../types/apex';
import {
  formatPixKeyInputValue,
  getPixKeyTypeLabel,
  isPixPaymentMethod,
  listConfiguredPixKeys,
  normalizePixKeyType,
  PIX_NATURE_ORDER,
  resolveConfiguredPaymentMethods,
  resolveDefaultOfficePixSelection,
  resolvePixKeyForType,
} from '../utils/documentTemplates';

interface PaymentMethodFieldProps {
  method: string;
  onMethodChange: (next: string) => void;
  pixType?: PixKeyType | string;
  onPixTypeChange?: (next: PixKeyType) => void;
  pixKey?: string;
  onPixKeyChange?: (next: string) => void;
  provider?: ProviderConfig;
  issuerClient?: Client;
  label?: string;
  compact?: boolean;
  testIdPrefix?: string;
  onSavePixToRegistry?: (pixType: PixKeyType, pixKey: string) => void;
}

const getPixPlaceholder = (type: PixKeyType): string => {
  switch (type) {
    case 'celular':
      return '(00) 90000-0000';
    case 'cpf':
      return '000.000.000-00';
    case 'cnpj':
      return '00.000.000/0001-00';
    case 'email':
      return 'financeiro@empresa.com.br';
    case 'aleatoria':
      return 'Ex.: 550e8400-e29b-41d4-a716-446655440000';
    default:
      return 'Informe a chave PIX';
  }
};

export function PaymentMethodField({
  method,
  onMethodChange,
  pixType,
  onPixTypeChange,
  pixKey,
  onPixKeyChange,
  provider,
  issuerClient,
  label = 'Forma de pagamento',
  compact = false,
  testIdPrefix = 'payment',
  onSavePixToRegistry,
}: PaymentMethodFieldProps) {
  const methods = resolveConfiguredPaymentMethods(provider, issuerClient, method);
  const showPix = isPixPaymentMethod(method) && Boolean(onPixTypeChange && onPixKeyChange);
  const pixSource = issuerClient || provider;
  const configuredKeys = listConfiguredPixKeys(pixSource);
  const defaultResolved = resolveDefaultOfficePixSelection(pixSource);
  const activePixType = normalizePixKeyType(pixType || defaultResolved.type);
  const resolvedPix = resolvePixKeyForType(activePixType, pixSource);
  const registeredForType = resolvedPix.value;
  const currentKey = pixKey ?? '';
  const hasRegistered = resolvedPix.foundInRegistration && Boolean(registeredForType.trim());
  const matchesRegistered =
    hasRegistered && currentKey.trim() === registeredForType.trim();

  const handleMethodSelect = (nextMethod: string) => {
    onMethodChange(nextMethod);
    if (isPixPaymentMethod(nextMethod) && onPixTypeChange && onPixKeyChange) {
      const auto = resolveDefaultOfficePixSelection(pixSource);
      const nextType = pixType ? normalizePixKeyType(pixType) : auto.type;
      onPixTypeChange(nextType);
      if (!currentKey.trim()) {
        const autoKey = resolvePixKeyForType(nextType, pixSource).value;
        if (autoKey) onPixKeyChange(autoKey);
      }
    }
  };

  const handlePixTypeSelect = (nextType: PixKeyType) => {
    onPixTypeChange?.(nextType);
    const autoKey = resolvePixKeyForType(nextType, pixSource).value;
    onPixKeyChange?.(autoKey);
  };

  return (
    <div className="space-y-2">
      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
        {label}
        <select
          data-testid={`${testIdPrefix}-method-select`}
          value={method}
          onChange={(e) => handleMethodSelect(e.target.value)}
          className={`mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 ${
            compact ? 'py-1.5 text-xs' : 'py-2 text-sm'
          } font-bold text-[#0B1F40] dark:text-[#F1F3F8]`}
        >
          {methods.map((pm) => (
            <option key={pm} value={pm}>
              {pm}
            </option>
          ))}
        </select>
      </label>

      {showPix && (
        <div
          data-testid={`${testIdPrefix}-pix-panel`}
          className="rounded-xl border border-[#D4A437]/40 bg-[#FDFBF5] dark:bg-[#131C2B] p-2.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              <KeyRound className="h-3.5 w-3.5 text-[#C9A23A]" aria-hidden="true" />
              Dados da chave PIX
            </span>
            {hasRegistered ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E7A4F] dark:text-[#4CC38A]">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                {matchesRegistered
                  ? 'Carregada automaticamente do cadastro'
                  : 'Editada manualmente'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#92600A] dark:text-[#E8C15A]">
                <AlertCircle className="h-3 w-3" aria-hidden="true" />
                Não consta no cadastro — informe manualmente
              </span>
            )}
          </div>

          {configuredKeys.length > 0 && (
            <div
              role="group"
              aria-label="Seleção rápida de chave PIX cadastrada"
              className="flex flex-wrap items-center gap-1.5"
            >
              <span className="text-[11px] font-semibold text-[#5A6D88] dark:text-[#8FA4C2] mr-0.5">
                Chaves salvas:
              </span>
              {configuredKeys.map((entry) => {
                const isSelected = activePixType === entry.type && currentKey.trim() === entry.value;
                return (
                  <button
                    key={entry.type}
                    type="button"
                    data-testid={`${testIdPrefix}-pix-quick-${entry.type}`}
                    aria-pressed={isSelected}
                    onClick={() => handlePixTypeSelect(entry.type)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 border ${
                      isSelected
                        ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] border-[#0B1F40] dark:border-[#D4A437]'
                        : 'bg-white dark:bg-[#0A1424] text-[#0B1F40] dark:text-[#E2E8F0] border-[#D8E1EE] dark:border-[#243656] hover:border-[#0B1F40] dark:hover:border-[#D4A437]'
                    }`}
                  >
                    {entry.label}
                    {entry.isDefault ? ' (Padrão)' : ''}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <label className="block sm:col-span-2 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Natureza da chave
              <select
                data-testid={`${testIdPrefix}-pix-type`}
                value={activePixType}
                onChange={(e) => handlePixTypeSelect(e.target.value as PixKeyType)}
                className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {PIX_NATURE_ORDER.map((nature) => {
                  const hasKey = resolvePixKeyForType(nature, pixSource).foundInRegistration;
                  return (
                    <option key={nature} value={nature}>
                      {getPixKeyTypeLabel(nature)}
                      {hasKey ? ' · cadastrada' : ''}
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="block sm:col-span-3 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Chave PIX ({getPixKeyTypeLabel(activePixType)})
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  type="text"
                  data-testid={`${testIdPrefix}-pix-key`}
                  value={currentKey}
                  onChange={(e) =>
                    onPixKeyChange?.(formatPixKeyInputValue(e.target.value, activePixType))
                  }
                  placeholder={getPixPlaceholder(activePixType)}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num tabular-nums font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
                />
                {onSavePixToRegistry && currentKey.trim() && !matchesRegistered && (
                  <button
                    type="button"
                    onClick={() => onSavePixToRegistry(activePixType, currentKey.trim())}
                    title="Salvar esta chave PIX no cadastro padrão"
                    className="inline-flex items-center gap-1 shrink-0 rounded-lg border border-[#0B1F40]/25 dark:border-[#D4A437]/40 bg-[#0B1F40]/5 dark:bg-[#D4A437]/10 px-2 py-1.5 text-[11px] font-bold text-[#0B1F40] dark:text-[#E8C15A] hover:brightness-95 cursor-pointer whitespace-nowrap"
                  >
                    <Save className="h-3 w-3" />
                    Salvar
                  </button>
                )}
              </div>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
