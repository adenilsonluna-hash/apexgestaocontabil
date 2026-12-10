import { CheckCircle2, KeyRound, RefreshCw, Sparkles, X } from 'lucide-react';
import { PixKeyType } from '../types/apex';
import {
  formatPixKeyInputValue,
  generateRandomPixKeyUuid,
  getPixKeyTypeLabel,
  PIX_NATURE_ORDER,
} from '../utils/documentTemplates';
import { useConfirmAction } from './ConfirmDialogContext';

interface OfficePixKeysManagerProps {
  defaultPixType: PixKeyType;
  pixKeys: Partial<Record<PixKeyType, string>>;
  beneficiaryName: string;
  officeDoc?: string;
  officePhone?: string;
  officeEmail?: string;
  disabled?: boolean;
  onDefaultTypeChange: (next: PixKeyType) => void;
  onKeyChange: (type: PixKeyType, nextValue: string) => void;
  onBeneficiaryChange: (nextName: string) => void;
}

const PIX_NATURE_META: Record<
  PixKeyType,
  {
    label: string;
    shortDesc: string;
    placeholder: string;
  }
> = {
  cnpj: {
    label: 'CNPJ',
    shortDesc: 'Pessoa Jurídica do escritório',
    placeholder: '00.000.000/0001-00',
  },
  cpf: {
    label: 'CPF',
    shortDesc: 'Titular / Contador pessoa física',
    placeholder: '000.000.000-00',
  },
  celular: {
    label: 'Celular',
    shortDesc: 'Telefone com DDD vinculado ao banco',
    placeholder: '(00) 90000-0000',
  },
  aleatoria: {
    label: 'Chave Aleatória',
    shortDesc: 'Chave EVP cadastrada no banco',
    placeholder: 'Ex.: 550e8400-e29b-41d4-a716-446655440000',
  },
  email: {
    label: 'E-mail',
    shortDesc: 'Endereço financeiro ou institucional',
    placeholder: 'financeiro@escritorio.com.br',
  },
};

export function OfficePixKeysManager({
  defaultPixType,
  pixKeys,
  beneficiaryName,
  officeDoc,
  officePhone,
  officeEmail,
  disabled = false,
  onDefaultTypeChange,
  onKeyChange,
  onBeneficiaryChange,
}: OfficePixKeysManagerProps) {
  const { confirmDelete } = useConfirmAction();
  const configuredEntries = PIX_NATURE_ORDER.filter((t) => Boolean(pixKeys[t]?.trim()));
  const activeDefaultKey = (pixKeys[defaultPixType] || '').trim();

  const officeDocDigits = String(officeDoc || '').replace(/\D/g, '');
  const officePhoneDigits = String(officePhone || '').replace(/\D/g, '');
  const cleanOfficeEmail = String(officeEmail || '').trim();

  const getQuickFillAction = (
    type: PixKeyType,
  ): { label: string; onClick: () => void } | null => {
    if (disabled) return null;
    if (type === 'cnpj' && officeDocDigits.length === 14) {
      return {
        label: 'Usar CNPJ do escritório',
        onClick: () => onKeyChange('cnpj', formatPixKeyInputValue(officeDocDigits, 'cnpj')),
      };
    }
    if (type === 'cpf' && officeDocDigits.length === 11) {
      return {
        label: 'Usar CPF do titular',
        onClick: () => onKeyChange('cpf', formatPixKeyInputValue(officeDocDigits, 'cpf')),
      };
    }
    if (type === 'celular' && officePhoneDigits.length >= 10) {
      return {
        label: 'Usar telefone',
        onClick: () =>
          onKeyChange('celular', formatPixKeyInputValue(officePhoneDigits, 'celular')),
      };
    }
    if (type === 'email' && cleanOfficeEmail.includes('@')) {
      return {
        label: 'Usar e-mail',
        onClick: () => onKeyChange('email', cleanOfficeEmail),
      };
    }
    if (type === 'aleatoria') {
      return {
        label: 'Gerar chave EVP',
        onClick: () => onKeyChange('aleatoria', generateRandomPixKeyUuid()),
      };
    }
    return null;
  };

  return (
    <section
      data-testid="office-pix-keys-manager"
      aria-labelledby="office-pix-keys-heading"
      className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0A1424]/70 p-4 space-y-4"
    >
      {/* Header + Beneficiary */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3 border-b border-[#E4EBF4] dark:border-[#1E2E4A]">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-[#0B1F40] dark:bg-[#172C4F] text-[#E8C15A] flex items-center justify-center shrink-0">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h4
              id="office-pix-keys-heading"
              className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              Chaves PIX Padrão do Escritório
            </h4>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Cadastre as chaves por natureza (CNPJ, CPF, Celular, Aleatória e E-mail) e defina qual será selecionada automaticamente ao emitir recibos.
            </p>
          </div>
        </div>

        <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] flex flex-wrap items-center gap-2 shrink-0">
          <span className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
            {configuredEntries.length}/{PIX_NATURE_ORDER.length} cadastrada(s)
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Padrão:{' '}
            <strong className="text-[#0B1F40] dark:text-[#E8C15A]">
              {getPixKeyTypeLabel(defaultPixType)}
            </strong>
          </span>
        </div>
      </div>

      {/* Beneficiary Row + Default Nature Summary */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <label className="block md:col-span-5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
          Beneficiário PIX (nome exibido nos recibos)
          <input
            type="text"
            data-testid="office-pix-beneficiary"
            disabled={disabled}
            value={beneficiaryName}
            onChange={(e) => onBeneficiaryChange(e.target.value)}
            placeholder="Nome do titular ou razão social da conta"
            className="mt-1 w-full rounded-lg border border-[#D8E1EE] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] px-3 py-2 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
          />
        </label>

        <div className="md:col-span-7 rounded-lg border border-[#E2E8F2] dark:border-[#1E2E4A] bg-white dark:bg-[#0D1B33] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 text-xs">
            <span className="text-[#5A6D88] dark:text-[#8FA4C2]">
              Seleção automática em novos recibos:
            </span>{' '}
            <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">
              PIX {getPixKeyTypeLabel(defaultPixType)}
            </strong>
            {activeDefaultKey ? (
              <span className="ml-1.5 font-mono-num tabular-nums text-[#0E7A4F] dark:text-[#4CC38A] font-semibold">
                · {activeDefaultKey}
              </span>
            ) : (
              <span className="ml-1.5 text-[#92600A] dark:text-[#E8C15A] font-semibold">
                · Preencha a chave abaixo para ativar
              </span>
            )}
          </div>
          {activeDefaultKey && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0E7A4F] dark:text-[#4CC38A] whitespace-nowrap shrink-0">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Pronta para recibos
            </span>
          )}
        </div>
      </div>

      {/* Per-nature PIX Key Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {PIX_NATURE_ORDER.map((nature) => {
          const meta = PIX_NATURE_META[nature];
          const value = pixKeys[nature] || '';
          const isDefault = defaultPixType === nature;
          const isFilled = Boolean(value.trim());
          const quickAction = getQuickFillAction(nature);

          return (
            <div
              key={nature}
              data-testid={`office-pix-card-${nature}`}
              data-default={isDefault ? 'true' : 'false'}
              className={`rounded-xl border p-3 space-y-2 transition ${
                isDefault
                  ? 'border-[#0B1F40] dark:border-[#D4A437] bg-white dark:bg-[#111F36]'
                  : 'border-[#E0E4EC] dark:border-[#22314D] bg-white/80 dark:bg-[#0D1B33]/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                    <span>{meta.label}</span>
                    <span aria-hidden="true" className="text-[#94A3B8]">
                      ·
                    </span>
                    <span className="font-medium text-[11px] text-[#5A6D88] dark:text-[#9AA8C0] truncate">
                      {meta.shortDesc}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={disabled}
                  data-testid={`office-pix-set-default-${nature}`}
                  aria-pressed={isDefault}
                  onClick={() => onDefaultTypeChange(nature)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                    isDefault
                      ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                      : 'border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0A1424] text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  {isDefault && <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  <span>{isDefault ? 'Padrão' : 'Definir padrão'}</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  aria-label={`Chave PIX ${meta.label}`}
                  data-testid={`settings-pix-${nature}`}
                  disabled={disabled}
                  value={value}
                  onChange={(e) =>
                    onKeyChange(nature, formatPixKeyInputValue(e.target.value, nature))
                  }
                  placeholder={meta.placeholder}
                  className="w-full rounded-lg border border-[#D8E1EE] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8] focus:outline-none focus:border-[#0B1F40] dark:focus:border-[#D4A437]"
                />
                {isFilled && !disabled && (
                  <button
                    type="button"
                    aria-label={`Limpar chave PIX ${meta.label}`}
                    onClick={async () => {
                      const ok = await confirmDelete({
                        entityLabel: `chave PIX (${meta.label})`,
                        itemName: value,
                        confirmLabel: 'Remover chave',
                      });
                      if (!ok) return;
                      onKeyChange(nature, '');
                    }}
                    className="p-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] text-[#64748B] hover:text-[#B03A2E] dark:hover:text-[#F07B6E] cursor-pointer shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span
                  className={
                    isFilled
                      ? 'font-semibold text-[#0E7A4F] dark:text-[#4CC38A]'
                      : 'text-[#64748B] dark:text-[#8FA4C2]'
                  }
                >
                  {isFilled ? 'Cadastrada para seleção automática' : 'Opcional — editável no recibo'}
                </span>

                {quickAction && (
                  <button
                    type="button"
                    data-testid={`office-pix-quickfill-${nature}`}
                    onClick={quickAction.onClick}
                    className="inline-flex items-center gap-1 font-bold text-[#0B1F40] dark:text-[#E8C15A] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {nature === 'aleatoria' && (
                      <RefreshCw className="h-3 w-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>{quickAction.label}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
