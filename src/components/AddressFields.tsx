import { useState } from 'react';
import { Loader2, MapPin, Search } from 'lucide-react';
import { StructuredAddress } from '../types/apex';
import {
  BRAZIL_UFS,
  formatCep,
  formatStructuredAddress,
  hasStructuredAddressData,
  lookupViaCep,
} from '../utils/address';

interface AddressFieldsProps {
  value: StructuredAddress;
  onChange: (next: StructuredAddress) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  required?: boolean;
  showSummaryPreview?: boolean;
  inputBgClass?: string;
}

export function AddressFields({
  value,
  onChange,
  title = 'Endereço detalhado',
  subtitle,
  compact = false,
  required = false,
  showSummaryPreview = false,
  inputBgClass = 'bg-[#F4F6FA] dark:bg-[#0A1424]',
}: AddressFieldsProps) {
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupFeedback, setLookupFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const patch = (partial: Partial<StructuredAddress>) => {
    onChange({
      ...value,
      ...partial,
    });
  };

  const handleLookupCep = async () => {
    setLookingUp(true);
    setLookupFeedback(null);
    try {
      const res = await lookupViaCep(value.cep);
      if (!res.ok) {
        setLookupFeedback({ ok: false, msg: res.message });
        return;
      }
      onChange({
        ...value,
        cep: res.cep,
        logradouro: res.logradouro || value.logradouro,
        bairro: res.bairro || value.bairro,
        cidade: res.cidade || value.cidade,
        uf: res.uf || value.uf,
      });
      setLookupFeedback({ ok: true, msg: 'CEP localizado e preenchido.' });
    } finally {
      setLookingUp(false);
    }
  };

  const previewText = showSummaryPreview && hasStructuredAddressData(value)
    ? formatStructuredAddress(value)
    : '';

  const spacingClass = compact ? 'space-y-2.5' : 'space-y-3';
  const inputPad = compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-sm';

  return (
    <div
      className={`rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] ${
        compact ? 'p-3' : 'p-3.5'
      } ${spacingClass}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <MapPin className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437] shrink-0" />
          <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
            {title}
          </span>
        </div>
        {subtitle && (
          <span className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">{subtitle}</span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-6">
          CEP
          <div className="mt-1 flex items-center gap-1.5">
            <input
              type="text"
              inputMode="numeric"
              maxLength={9}
              placeholder="00000-000"
              value={value.cep}
              onChange={(e) => {
                setLookupFeedback(null);
                patch({ cep: formatCep(e.target.value) });
              }}
              className={`min-w-0 flex-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] ${inputBgClass} ${inputPad} font-normal font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]`}
            />
            <button
              type="button"
              onClick={() => void handleLookupCep()}
              disabled={lookingUp || value.cep.replace(/\D/g, '').length !== 8}
              title="Buscar endereço pelo CEP"
              aria-label="Buscar CEP"
              className="inline-flex items-center gap-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-2 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#8C6A12] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45"
            >
              {lookingUp ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              <span>Buscar</span>
            </button>
          </div>
        </label>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-6">
          Bairro
          <input
            type="text"
            placeholder="Ex.: Centro"
            value={value.bairro}
            onChange={(e) => patch({ bairro: e.target.value })}
            className={`mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] ${inputBgClass} ${inputPad} font-normal text-[#0B1F40] dark:text-[#F1F3F8]`}
          />
        </label>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-9">
          Rua / Logradouro {required ? '*' : ''}
          <input
            type="text"
            required={required}
            placeholder="Ex.: Av. 25 de Agosto"
            value={value.logradouro}
            onChange={(e) => patch({ logradouro: e.target.value })}
            className={`mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] ${inputBgClass} ${inputPad} font-normal text-[#0B1F40] dark:text-[#F1F3F8]`}
          />
        </label>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-3">
          Número {required ? '*' : ''}
          <input
            type="text"
            required={required}
            placeholder="Ex.: 3224"
            value={value.numero}
            onChange={(e) => patch({ numero: e.target.value })}
            className={`mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] ${inputBgClass} ${inputPad} font-normal font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]`}
          />
        </label>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-4">
          Complemento
          <input
            type="text"
            placeholder="Sala, Bloco, Apto..."
            value={value.complemento || ''}
            onChange={(e) => patch({ complemento: e.target.value })}
            className={`mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] ${inputBgClass} ${inputPad} font-normal text-[#0B1F40] dark:text-[#F1F3F8]`}
          />
        </label>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-5">
          Cidade
          <input
            type="text"
            placeholder="Ex.: Rio Branco"
            value={value.cidade}
            onChange={(e) => patch({ cidade: e.target.value })}
            className={`mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] ${inputBgClass} ${inputPad} font-normal text-[#0B1F40] dark:text-[#F1F3F8]`}
          />
        </label>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-3">
          UF
          <select
            value={value.uf}
            onChange={(e) => patch({ uf: e.target.value })}
            className={`mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] ${inputBgClass} ${inputPad} font-normal text-[#0B1F40] dark:text-[#F1F3F8]`}
          >
            <option value="">UF</option>
            {BRAZIL_UFS.map((ufCode) => (
              <option key={ufCode} value={ufCode}>
                {ufCode}
              </option>
            ))}
          </select>
        </label>
      </div>

      {lookupFeedback && (
        <div
          className={`text-[11px] font-semibold ${
            lookupFeedback.ok
              ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
              : 'text-[#B03A2E] dark:text-[#F07B6E]'
          }`}
        >
          {lookupFeedback.msg}
        </div>
      )}

      {previewText && (
        <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] border-t border-[#E0E4EC] dark:border-[#22314D] pt-2">
          <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">Endereço formatado:</span>{' '}
          {previewText}
        </div>
      )}
    </div>
  );
}
