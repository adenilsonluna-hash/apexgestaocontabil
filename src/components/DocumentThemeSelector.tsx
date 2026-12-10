import { Check, Palette } from 'lucide-react';
import type { DocumentThemeId } from '../types/apex';
import {
  DOCUMENT_THEME_LIST,
  normalizeDocumentThemeId,
} from '../utils/documentThemes';

interface DocumentThemeSelectProps {
  value?: DocumentThemeId;
  onChange: (themeId: DocumentThemeId) => void;
  ariaLabel?: string;
  compact?: boolean;
  suffix?: string;
}

export function DocumentThemeSelect({
  value,
  onChange,
  ariaLabel = 'Modelo profissional do documento',
  compact = false,
  suffix,
}: DocumentThemeSelectProps) {
  const currentId = normalizeDocumentThemeId(value);

  return (
    <div className="inline-flex items-center gap-1.5">
      <Palette className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#ECC662] shrink-0" />
      <select
        aria-label={ariaLabel}
        data-testid="document-theme-select"
        value={currentId}
        onChange={(e) => onChange(normalizeDocumentThemeId(e.target.value))}
        className={`rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D192D] font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-xs'
        }`}
      >
        {DOCUMENT_THEME_LIST.map((theme) => (
          <option key={theme.id} value={theme.id}>
            {suffix ? `${theme.name} (${suffix})` : theme.name}
          </option>
        ))}
      </select>
    </div>
  );
}

interface DocumentThemeGalleryProps {
  value?: DocumentThemeId;
  onChange: (themeId: DocumentThemeId) => void;
  disabled?: boolean;
}

/**
 * Visual 6-card gallery for Settings showing crisp white-paper miniature previews
 * of every professional accounting document model.
 */
export function DocumentThemeGallery({
  value,
  onChange,
  disabled = false,
}: DocumentThemeGalleryProps) {
  const activeId = normalizeDocumentThemeId(value);

  return (
    <div
      data-testid="document-theme-gallery"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
    >
      {DOCUMENT_THEME_LIST.map((theme) => {
        const selected = theme.id === activeId;
        return (
          <button
            key={theme.id}
            type="button"
            disabled={disabled}
            data-testid={`document-theme-card-${theme.id}`}
            aria-pressed={selected}
            onClick={() => onChange(theme.id)}
            className={`flex flex-col justify-start text-left rounded-2xl border p-3 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
              selected
                ? 'border-[#D4A437] bg-[#FDF9EC] dark:bg-[#1E2218] ring-2 ring-[#D4A437]/35 shadow-xs'
                : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] hover:border-[#D4A437]/60'
            }`}
          >
            {/* Miniature crisp white paper preview */}
            <div
              className="w-full rounded-lg border p-2.5 mb-2.5 shadow-2xs"
              style={{
                backgroundColor: theme.css.pageBg,
                borderColor: theme.css.ruleSoft,
              }}
            >
              {/* Top accent treatment */}
              {theme.headerStyle === 'accent_bar' && (
                <div className="flex gap-0.5 mb-1.5">
                  <div
                    className="h-1 flex-1 rounded-full"
                    style={{ backgroundColor: theme.css.primary }}
                  />
                  <div
                    className="h-1 w-8 rounded-full"
                    style={{ backgroundColor: theme.css.accent }}
                  />
                </div>
              )}
              {theme.headerStyle === 'double_rule' && (
                <div className="space-y-0.5 mb-1.5">
                  <div className="h-[2px] w-full" style={{ backgroundColor: theme.css.primary }} />
                  <div className="h-[1px] w-full" style={{ backgroundColor: theme.css.accent }} />
                </div>
              )}

              {/* Mini title */}
              <div
                className="text-[9px] font-extrabold tracking-wider text-center uppercase"
                style={{ color: theme.css.primary }}
              >
                BALANÇO PATRIMONIAL
              </div>

              {/* Mini column rules */}
              <div
                className="mt-1.5 py-0.5 px-1 flex justify-between text-[7px] font-bold"
                style={{
                  borderTop: `1px solid ${theme.css.ruleStrong}`,
                  borderBottom: `1px solid ${theme.css.ruleStrong}`,
                  color: theme.css.ink,
                }}
              >
                <span>Código · Classificação · Descrição</span>
                <span>Saldo Atual</span>
              </div>

              {/* Mini zebra rows */}
              <div className="mt-1 space-y-0.5 font-mono-num text-[7px]">
                <div
                  className="px-1 py-0.5 flex justify-between font-bold"
                  style={{ backgroundColor: theme.css.zebraBg, color: theme.css.ink }}
                >
                  <span>1 · ATIVO</span>
                  <span>1.274.421,57D</span>
                </div>
                <div
                  className="px-1 py-0.5 flex justify-between"
                  style={{ backgroundColor: theme.css.pageBg, color: theme.css.ink }}
                >
                  <span className="pl-2">1.1 · ATIVO CIRCULANTE</span>
                  <span>1.245.158,25D</span>
                </div>
                <div
                  className="px-1 py-0.5 flex justify-between"
                  style={{ backgroundColor: theme.css.zebraBg, color: theme.css.muted }}
                >
                  <span className="pl-4">1.1.01.01 · CAIXA GERAL</span>
                  <span>415.453,75D</span>
                </div>
              </div>
            </div>

            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                    {theme.shortName}
                  </span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[9px] font-extrabold uppercase shrink-0"
                    style={{
                      backgroundColor: `${theme.css.primary}15`,
                      color: theme.css.primary,
                    }}
                  >
                    {theme.badge}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-[#4B5A73] dark:text-[#B3BFD3]">
                  {theme.description}
                </p>
              </div>
              {selected && (
                <span className="h-5 w-5 rounded-full bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] flex items-center justify-center shrink-0">
                  <Check className="h-3 w-3" />
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
