import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { RotateCcw, Sliders, Sparkles, Trash2, Type, Upload } from 'lucide-react';
import {
  BrandLetterSpacingMode,
  BrandSettings,
  LogoRadiusMode,
  LogoResolutionMode,
  SloganCaseMode,
} from '../types/apex';
import {
  DEFAULT_APEX_LOGO_PATH,
  DEFAULT_APEX_SLOGAN,
  DEFAULT_APEX_TITLE,
  DEFAULT_LOGO_BOX_SIZE,
  DEFAULT_SLOGAN_FONT_SIZE,
  DEFAULT_TITLE_FONT_SIZE,
  DEFAULT_WHITE_THRESHOLD,
  getLogoResolutionPx,
  normalizeBrandSettings,
  processLogoUploadFile,
} from '../utils/brandMedia';
import { BrandLogo } from './BrandLogo';
import { Modal } from './Modal';
import { useConfirmAction } from './ConfirmDialogContext';

interface BrandCustomizationEditorProps {
  value: BrandSettings;
  entityName: string;
  allowResetDefault?: boolean;
  isClientEntity?: boolean;
  onChange: (next: BrandSettings) => void;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

const RESOLUTION_OPTIONS: Array<{ id: LogoResolutionMode; label: string; detail: string }> = [
  { id: 'padrao', label: 'Padrão', detail: '480px' },
  { id: 'hd', label: 'HD', detail: '960px' },
  { id: 'ultra', label: 'Ultra HD', detail: '1600px' },
];

const RADIUS_OPTIONS: Array<{ id: LogoRadiusMode; label: string }> = [
  { id: 'quadrado', label: 'Quadrado' },
  { id: 'arredondado', label: 'Arredondado' },
  { id: 'circular', label: 'Circular' },
];

const SPACING_OPTIONS: Array<{ id: BrandLetterSpacingMode; label: string }> = [
  { id: 'compacto', label: 'Compacto' },
  { id: 'normal', label: 'Normal' },
  { id: 'amplo', label: 'Amplo' },
];

const SLOGAN_CASE_OPTIONS: Array<{ id: SloganCaseMode; label: string }> = [
  { id: 'normal', label: 'Como digitado' },
  { id: 'uppercase', label: 'MAIÚSCULAS' },
  { id: 'capitalize', label: 'Iniciais Maiúsculas' },
  { id: 'lowercase', label: 'minúsculas' },
];

const BG_OPTIONS: Array<{ id: NonNullable<BrandSettings['logoBg']>; label: string }> = [
  { id: 'dark_emblem', label: 'Emblema escuro' },
  { id: 'light', label: 'Fundo claro' },
  { id: 'auto', label: 'Automático' },
  { id: 'transparent', label: 'Transparente' },
];

export function BrandCustomizationEditor({
  value,
  entityName,
  allowResetDefault = false,
  isClientEntity = false,
  onChange,
  onNotify,
}: BrandCustomizationEditorProps) {
  const { confirmDelete } = useConfirmAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);

  const normalized: Required<BrandSettings> = normalizeBrandSettings(value, {
    logoUrl: allowResetDefault ? DEFAULT_APEX_LOGO_PATH : '',
    title: allowResetDefault ? DEFAULT_APEX_TITLE : '',
    slogan: allowResetDefault ? DEFAULT_APEX_SLOGAN : '',
    sloganCase: 'normal',
    logoScale: 100,
    logoFit: 'contain',
    logoBg: 'dark_emblem',
    removeWhiteBg: true,
    whiteThreshold: DEFAULT_WHITE_THRESHOLD,
    trimEmptySpace: true,
    adaptDarkInk: true,
    logoResolution: 'hd',
    logoRadius: 'arredondado',
    logoBoxSize: DEFAULT_LOGO_BOX_SIZE,
    titleFontSize: DEFAULT_TITLE_FONT_SIZE,
    sloganFontSize: DEFAULT_SLOGAN_FONT_SIZE,
    letterSpacing: 'normal',
    logoSharpen: false,
  });

  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessing(true);
    try {
      const dataUrl = await processLogoUploadFile(file, normalized.logoResolution);
      onChange({
        ...normalized,
        logoUrl: dataUrl,
        logoScale: 100,
        logoFit: 'contain',
      });
      onNotify?.(
        `Logomarca carregada em resolução ${normalized.logoResolution.toUpperCase()} (${getLogoResolutionPx(normalized.logoResolution)}px).`,
        true,
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Não foi possível processar a imagem.');
    } finally {
      setProcessing(false);
    }
  };

  const handleResetDefault = () => {
    onChange({
      logoUrl: DEFAULT_APEX_LOGO_PATH,
      title: DEFAULT_APEX_TITLE,
      slogan: DEFAULT_APEX_SLOGAN,
      sloganCase: 'normal',
      logoScale: 100,
      logoFit: 'contain',
      logoBg: 'dark_emblem',
      removeWhiteBg: true,
      whiteThreshold: DEFAULT_WHITE_THRESHOLD,
      trimEmptySpace: true,
      adaptDarkInk: true,
      logoResolution: 'hd',
      logoRadius: 'arredondado',
      logoBoxSize: DEFAULT_LOGO_BOX_SIZE,
      titleFontSize: DEFAULT_TITLE_FONT_SIZE,
      sloganFontSize: DEFAULT_SLOGAN_FONT_SIZE,
      letterSpacing: 'normal',
      logoSharpen: false,
    });
  };

  const isCustomLogo =
    Boolean(normalized.logoUrl) && (!allowResetDefault || normalized.logoUrl !== DEFAULT_APEX_LOGO_PATH);
  const hasModifiedDefault =
    isCustomLogo ||
    !normalized.logoUrl ||
    !normalized.removeWhiteBg ||
    normalized.title.trim() !== DEFAULT_APEX_TITLE ||
    normalized.slogan.trim() !== DEFAULT_APEX_SLOGAN ||
    normalized.titleFontSize !== DEFAULT_TITLE_FONT_SIZE ||
    normalized.sloganFontSize !== DEFAULT_SLOGAN_FONT_SIZE ||
    normalized.logoBoxSize !== DEFAULT_LOGO_BOX_SIZE ||
    normalized.logoScale !== 100 ||
    normalized.logoResolution !== 'hd' ||
    normalized.logoRadius !== 'arredondado' ||
    normalized.logoBg !== 'dark_emblem' ||
    normalized.letterSpacing !== 'normal' ||
    normalized.sloganCase !== 'normal' ||
    normalized.logoSharpen;

  return (
    <div
      data-testid="brand-customization-editor"
      className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
    >
      {/* Controls Column */}
      <div className="xl:col-span-7 space-y-4">
        {/* Upload & Reset Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={processing}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {processing ? 'Processando...' : 'Alterar imagem da logo'}
          </button>

          {allowResetDefault && hasModifiedDefault && (
            <button
              type="button"
              onClick={handleResetDefault}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2 text-xs font-bold hover:bg-[#E7ECF5] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Restaurar padrão
            </button>
          )}

          {isCustomLogo && (
            <button
              type="button"
              onClick={async () => {
                const ok = await confirmDelete({
                  entityLabel: 'logomarca personalizada',
                  itemName: entityName || 'identidade visual',
                  confirmLabel: 'Remover imagem',
                });
                if (!ok) return;
                onChange({ ...normalized, logoUrl: '' });
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#B03A2E]/30 px-3 py-2 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] transition cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Remover imagem
            </button>
          )}

          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="hidden"
            onChange={handleFileSelect}
          />
        </div>

        {/* Text Lines */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Linha de cima (título)
            <input
              type="text"
              maxLength={40}
              value={normalized.title}
              onChange={(e) => onChange({ ...normalized, title: e.target.value })}
              placeholder={isClientEntity ? entityName : 'Ex.: GESTÃO'}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </label>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Segunda linha (slogan)
            <input
              type="text"
              maxLength={90}
              value={normalized.slogan}
              onChange={(e) => onChange({ ...normalized, slogan: e.target.value })}
              placeholder={
                isClientEntity
                  ? 'Ex.: Soluções comerciais com qualidade'
                  : 'Ex.: Contábil Inteligente'
              }
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </label>
        </div>

        {/* Typography Controls */}
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D]/60 p-3.5 space-y-3">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#D4A437]">
            <Type className="h-3.5 w-3.5" aria-hidden="true" />
            Tipografia e Tamanho das Letras
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              <span className="flex items-center justify-between">
                <span>Tamanho Linha 1 (Título)</span>
                <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                  {normalized.titleFontSize}px
                </strong>
              </span>
              <input
                type="range"
                min={11}
                max={22}
                step={1}
                aria-label="Tamanho da letra da linha de cima"
                value={normalized.titleFontSize}
                onChange={(e) =>
                  onChange({ ...normalized, titleFontSize: Number(e.target.value) })
                }
                className="mt-1.5 w-full accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
              />
            </label>

            <label className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              <span className="flex items-center justify-between">
                <span>Tamanho Linha 2 (Slogan)</span>
                <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                  {normalized.sloganFontSize}px
                </strong>
              </span>
              <input
                type="range"
                min={9}
                max={16}
                step={1}
                aria-label="Tamanho da letra da segunda linha"
                value={normalized.sloganFontSize}
                onChange={(e) =>
                  onChange({ ...normalized, sloganFontSize: Number(e.target.value) })
                }
                className="mt-1.5 w-full accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              Espaçamento entre letras
              <select
                aria-label="Espaçamento entre letras"
                value={normalized.letterSpacing}
                onChange={(e) =>
                  onChange({
                    ...normalized,
                    letterSpacing: e.target.value as BrandLetterSpacingMode,
                  })
                }
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {SPACING_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              Estilo do slogan
              <select
                aria-label="Estilo do slogan"
                value={normalized.sloganCase}
                onChange={(e) =>
                  onChange({ ...normalized, sloganCase: e.target.value as SloganCaseMode })
                }
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {SLOGAN_CASE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Resolution, Size & Emblem Controls */}
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D]/60 p-3.5 space-y-3">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#D4A437]">
            <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
            Resolução, Dimensões e Moldura da Logo
          </div>

          <div>
            <div className="text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1.5">
              Resolução de renderização e exportação
            </div>
            <div className="grid grid-cols-3 gap-2">
              {RESOLUTION_OPTIONS.map((res) => (
                <button
                  key={res.id}
                  type="button"
                  onClick={() => onChange({ ...normalized, logoResolution: res.id })}
                  className={`rounded-xl border px-2.5 py-2 text-center transition cursor-pointer ${
                    normalized.logoResolution === res.id
                      ? 'border-[#0B1F40] dark:border-[#D4A437] bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                      : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#8C6A12]'
                  }`}
                >
                  <div className="text-xs font-extrabold">{res.label}</div>
                  <div className="text-[10px] font-mono-num opacity-80">{res.detail}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              <span className="flex items-center justify-between">
                <span>Tamanho do ícone</span>
                <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                  {normalized.logoBoxSize}px
                </strong>
              </span>
              <input
                type="range"
                min={36}
                max={68}
                step={2}
                aria-label="Tamanho do ícone da logo"
                value={normalized.logoBoxSize}
                onChange={(e) => onChange({ ...normalized, logoBoxSize: Number(e.target.value) })}
                className="mt-1.5 w-full accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
              />
            </label>

            <label className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              <span className="flex items-center justify-between">
                <span>Zoom da imagem</span>
                <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                  {normalized.logoScale}%
                </strong>
              </span>
              <input
                type="range"
                min={60}
                max={150}
                step={5}
                aria-label="Zoom da imagem da logo"
                value={normalized.logoScale}
                onChange={(e) => onChange({ ...normalized, logoScale: Number(e.target.value) })}
                className="mt-1.5 w-full accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              Formato da borda
              <select
                aria-label="Formato da borda da logo"
                value={normalized.logoRadius}
                onChange={(e) =>
                  onChange({ ...normalized, logoRadius: e.target.value as LogoRadiusMode })
                }
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {RADIUS_OPTIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              Fundo do emblema
              <select
                aria-label="Fundo do emblema"
                value={normalized.logoBg}
                onChange={(e) =>
                  onChange({
                    ...normalized,
                    logoBg: e.target.value as NonNullable<BrandSettings['logoBg']>,
                  })
                }
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {BG_OPTIONS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              Enquadramento
              <select
                aria-label="Enquadramento da imagem"
                value={normalized.logoFit}
                onChange={(e) =>
                  onChange({ ...normalized, logoFit: e.target.value as 'contain' | 'cover' })
                }
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                <option value="contain">Conter inteira</option>
                <option value="cover">Preencher quadro</option>
              </select>
            </label>
          </div>
        </div>

        {/* Image Treatment Controls */}
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D]/60 p-3.5 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#D4A437]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Tratamento de Imagem e Nitidez
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={normalized.removeWhiteBg}
                onChange={(e) =>
                  onChange({
                    ...normalized,
                    removeWhiteBg: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
              />
              Retirar fundo branco
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={normalized.logoSharpen}
                onChange={(e) => onChange({ ...normalized, logoSharpen: e.target.checked })}
                className="h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
              />
              Realçar nitidez da logo
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={normalized.trimEmptySpace}
                onChange={(e) => onChange({ ...normalized, trimEmptySpace: e.target.checked })}
                className="h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
              />
              Recortar bordas vazias
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={normalized.adaptDarkInk}
                onChange={(e) => onChange({ ...normalized, adaptDarkInk: e.target.checked })}
                className="h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
              />
              Adaptar traços escuros
            </label>
          </div>

          {normalized.removeWhiteBg && (
            <label className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] pt-1">
              <span className="flex items-center justify-between">
                <span>Sensibilidade da remoção do fundo branco</span>
                <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                  {normalized.whiteThreshold}
                </strong>
              </span>
              <input
                type="range"
                min={180}
                max={250}
                step={2}
                aria-label="Sensibilidade da remoção do fundo branco"
                value={normalized.whiteThreshold}
                onChange={(e) =>
                  onChange({ ...normalized, whiteThreshold: Number(e.target.value) })
                }
                className="mt-1 w-full accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
              />
            </label>
          )}
        </div>
      </div>

      {/* Live Preview Column */}
      <div className="xl:col-span-5 space-y-3 xl:sticky xl:top-4">
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
              Pré-visualização ao vivo
            </span>
            <span className="font-mono-num text-[11px] font-bold text-[#8C6A12] dark:text-[#D4A437]">
              {normalized.logoResolution.toUpperCase()} · {getLogoResolutionPx(normalized.logoResolution)}px
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              Menu Lateral (Emblema)
            </div>
            <BrandLogo
              framed
              brand={normalized}
              companyName={isClientEntity ? entityName : undefined}
              fallbackName={isClientEntity ? entityName : DEFAULT_APEX_TITLE}
            />
          </div>

          <div className="space-y-1.5 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
            <div className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
              Cabeçalho / Relatórios
            </div>
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2.5">
              <BrandLogo
                brand={normalized}
                companyName={isClientEntity ? entityName : undefined}
                fallbackName={isClientEntity ? entityName : DEFAULT_APEX_TITLE}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D] text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
            <div>
              Ícone: <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{normalized.logoBoxSize}px</strong>
            </div>
            <div>
              Título: <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{normalized.titleFontSize}px</strong>
            </div>
            <div>
              Slogan: <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{normalized.sloganFontSize}px</strong>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface BrandCustomizationModalProps {
  open: boolean;
  title: string;
  entityName: string;
  initialValue?: BrandSettings;
  isClientEntity?: boolean;
  allowResetDefault?: boolean;
  onClose: () => void;
  onSave: (next: BrandSettings) => void;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

export function BrandCustomizationModal({
  open,
  title,
  entityName,
  initialValue,
  isClientEntity = true,
  allowResetDefault = false,
  onClose,
  onSave,
  onNotify,
}: BrandCustomizationModalProps) {
  const [draft, setDraft] = useState<BrandSettings>(initialValue || {});

  useEffect(() => {
    if (open) {
      setDraft(
        initialValue || {
          logoScale: 100,
          logoFit: 'contain',
          logoBg: 'dark_emblem',
          removeWhiteBg: true,
          whiteThreshold: DEFAULT_WHITE_THRESHOLD,
          trimEmptySpace: true,
          adaptDarkInk: true,
          logoResolution: 'hd',
          logoRadius: 'arredondado',
          logoBoxSize: DEFAULT_LOGO_BOX_SIZE,
          titleFontSize: DEFAULT_TITLE_FONT_SIZE,
          sloganFontSize: DEFAULT_SLOGAN_FONT_SIZE,
          letterSpacing: 'normal',
          logoSharpen: false,
          title: allowResetDefault ? DEFAULT_APEX_TITLE : '',
          slogan: allowResetDefault ? DEFAULT_APEX_SLOGAN : '',
          sloganCase: 'normal',
        },
      );
    }
  }, [open, initialValue, allowResetDefault]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  return (
    <Modal open={open} title={title} onClose={onClose} maxWidthClass="max-w-4xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        <BrandCustomizationEditor
          value={draft}
          entityName={entityName}
          allowResetDefault={allowResetDefault}
          isClientEntity={isClientEntity}
          onChange={setDraft}
          onNotify={onNotify}
        />

        <div className="flex justify-end gap-2 pt-3 border-t border-[#E0E4EC] dark:border-[#22314D]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
          >
            Salvar marca
          </button>
        </div>
      </form>
    </Modal>
  );
}
