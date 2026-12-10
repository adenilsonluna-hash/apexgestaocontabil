import { useMemo, useState } from 'react';
import {
  KeyRound,
  Search,
  Settings2,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  filterQuickCertificates,
  QuickCertificateItem,
} from '../utils/quickCertificatePicker';
import { CertificateStatusIcon } from './CertificateStatusIcon';

interface QuickCertificateScrollPickerProps {
  items: QuickCertificateItem[];
  selectedValue: string;
  alertDays?: number;
  onSelect: (item: QuickCertificateItem) => void;
  onOpenConfig: () => void;
  onGenerateDemoA1?: () => void;
  generatingDemo?: boolean;
  loading?: boolean;
}

export function QuickCertificateScrollPicker({
  items,
  selectedValue,
  alertDays,
  onSelect,
  onOpenConfig,
  onGenerateDemoA1,
  generatingDemo = false,
  loading = false,
}: QuickCertificateScrollPickerProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(
    () => filterQuickCertificates(items, query),
    [items, query],
  );

  const hasHostedA1 = items.some((item) => item.kind === 'a1');

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-1.5">
          <KeyRound className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#ECC662]" />
          <span>2. Selecionar Certificado</span>
          <span className="font-mono-num text-[11px] font-semibold text-[#5A6A85] dark:text-[#8DA2C0]">
            ({items.length})
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenConfig}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8C6A12] dark:text-[#ECC662] hover:underline cursor-pointer"
        >
          <Settings2 className="h-3 w-3" />
          Gerenciar
        </button>
      </div>

      {/* Compact Inline Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#64748B]" />
        <input
          type="text"
          aria-label="Filtrar certificado"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por nome, A1/A3 ou vencimento..."
          className="w-full rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-[#F8FAFD] dark:bg-[#0B1729] pl-8 pr-3 py-1.5 text-xs text-[#0B1F40] dark:text-[#F1F3F8] placeholder:text-[#6B7C93]"
        />
      </div>

      {/* Compact Single-Line Certificate Rows */}
      {loading ? (
        <div className="rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-[#F8FAFD] dark:bg-[#0B1729] px-3 py-3 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
          Carregando certificados configurados...
        </div>
      ) : (
        <div
          role="listbox"
          aria-label="Lista rápida de certificados digitais"
          data-testid="quick-cert-scroll-list"
          className="max-h-40 overflow-y-auto divide-y divide-[#EDF1F7] dark:divide-[#1A2D49] rounded-lg border border-[#DCE3EE] dark:border-[#223654] bg-white dark:bg-[#0B1729]"
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-3 text-center text-xs text-[#5A6A85] dark:text-[#94A8C7]">
              Nenhum certificado encontrado para "{query}".
            </div>
          ) : (
            filtered.map((item) => {
              const selected = item.value === selectedValue;
              const isBlocked = !item.canSign;
              const isExpiring = item.validityStatus === 'expirando';

              return (
                <button
                  key={item.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-testid={`quick-cert-option-${item.id}`}
                  onClick={() => onSelect(item)}
                  title={`${item.title} (${item.kind.toUpperCase()}) · ${item.holder} · Validade: ${item.expirationDateBr}`}
                  className={`w-full text-left px-2.5 py-2 transition-colors cursor-pointer flex items-center justify-between gap-2.5 whitespace-nowrap ${
                    selected
                      ? isBlocked
                        ? 'bg-[#FEF2F2] dark:bg-[#2B1216] ring-1 ring-inset ring-[#DC2626]/40'
                        : 'bg-[#FDF9EC] dark:bg-[#172A47] ring-1 ring-inset ring-[#D4A437]/60'
                      : 'hover:bg-[#F7FAFE] dark:hover:bg-[#132540]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <CertificateStatusIcon
                      report={item.validityReport}
                      alertDays={alertDays}
                      size="sm"
                    />
                    {item.isDefault && (
                      <Star
                        className="h-3 w-3 text-[#D4A437] fill-[#D4A437] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                      {item.title}
                    </span>
                    <span className="text-[11px] font-mono-num font-bold text-[#5A6A85] dark:text-[#8DA2C0] shrink-0">
                      · {item.kind.toUpperCase()}
                    </span>
                    {item.holder &&
                      !item.title
                        .replace(/[^a-z0-9]/gi, '')
                        .toLowerCase()
                        .includes(
                          item.holder
                            .replace(/[^a-z0-9]/gi, '')
                            .toLowerCase()
                            .slice(0, 10),
                        ) && (
                        <span className="hidden sm:inline text-[11px] text-[#64748B] dark:text-[#8DA2C0] truncate">
                          · {item.holder}
                        </span>
                      )}
                  </div>

                  <span
                    className={`font-mono-num tabular-nums text-[11px] font-bold shrink-0 ${
                      isBlocked
                        ? 'text-[#DC2626] dark:text-[#F87171]'
                        : isExpiring
                          ? 'text-[#EA580C] dark:text-[#FB923C]'
                          : 'text-[#4B5A73] dark:text-[#A5B6CE]'
                    }`}
                  >
                    {item.expirationDateBr}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}

      {!hasHostedA1 && onGenerateDemoA1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[#D4A437]/50 bg-[#FDF9EC]/60 dark:bg-[#211C10] px-3 py-1.5 text-[11px]">
          <span className="text-[#7A590C] dark:text-[#ECC662] font-semibold">
            Nenhum A1 configurado ainda.
          </span>
          <button
            type="button"
            onClick={onGenerateDemoA1}
            disabled={generatingDemo}
            className="inline-flex items-center gap-1 rounded-md bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2.5 py-1 text-[11px] font-bold hover:brightness-110 cursor-pointer disabled:opacity-60"
          >
            <Sparkles className="h-3 w-3" />
            {generatingDemo ? 'Carregando...' : 'Carregar A1 de teste'}
          </button>
        </div>
      )}
    </div>
  );
}
