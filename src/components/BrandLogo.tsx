import { useEffect, useState } from 'react';
import { APEX_LOGO_DARK, APEX_LOGO_LIGHT } from '../assets/apexLogos';
import { BrandSettings } from '../types/apex';
import {
  DEFAULT_APEX_LOGO_PATH,
  DEFAULT_APEX_SLOGAN,
  DEFAULT_APEX_TITLE,
  DEFAULT_LOGO_BOX_SIZE,
  DEFAULT_SLOGAN_FONT_SIZE,
  DEFAULT_TITLE_FONT_SIZE,
  formatSloganText,
  getLetterSpacingCss,
  getLogoRadiusClass,
  normalizeBrandSettings,
  processLogoImageUrl,
  resolveBrandDisplayLockup,
} from '../utils/brandMedia';

interface BrandLogoProps {
  brand?: BrandSettings;
  companyName?: string;
  fallbackName?: string;
  className?: string;
  framed?: boolean;
  subtitle?: string;
  showText?: boolean;
  badgeText?: string;
}

export function BrandLogo({
  brand,
  companyName,
  fallbackName = DEFAULT_APEX_TITLE,
  className = 'h-10 w-10',
  framed = false,
  subtitle,
  showText = true,
  badgeText,
}: BrandLogoProps) {
  const normalized = normalizeBrandSettings(brand, {
    logoUrl: !companyName ? DEFAULT_APEX_LOGO_PATH : '',
    title: !companyName ? DEFAULT_APEX_TITLE : '',
    slogan: !companyName ? DEFAULT_APEX_SLOGAN : '',
    sloganCase: 'normal',
    logoScale: 100,
    logoFit: 'contain',
    logoBg: 'dark_emblem',
    removeWhiteBg: true,
    whiteThreshold: 228,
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

  const resolvedLogoUrl = normalized.logoUrl.trim();
  const lockup = resolveBrandDisplayLockup({
    brandTitle: brand?.title !== undefined ? brand.title : !companyName ? DEFAULT_APEX_TITLE : undefined,
    companyName,
    fallbackName,
    logoUrl: resolvedLogoUrl,
    badgeText,
  });
  const displayName = lockup.title;
  const resolvedBadge = lockup.badge;
  const altText = (companyName || displayName || 'Logomarca').trim();

  const rawSloganText =
    brand?.slogan !== undefined
      ? normalized.slogan.trim()
      : subtitle !== undefined
        ? subtitle.trim()
        : !companyName
          ? DEFAULT_APEX_SLOGAN
          : '';
  const resolvedSloganText =
    brand?.slogan !== undefined || !companyName
      ? formatSloganText(rawSloganText, normalized.sloganCase)
      : rawSloganText;
  const effectiveSubtitle =
    subtitle !== undefined
      ? formatSloganText(subtitle, brand?.slogan !== undefined ? normalized.sloganCase : 'normal')
      : resolvedSloganText;

  const bgMode = normalized.logoBg;
  const isDarkEmblem = bgMode === 'dark_emblem';
  const effectiveAdaptDarkInk = Boolean(normalized.adaptDarkInk && isDarkEmblem);
  const radiusClass = getLogoRadiusClass(normalized.logoRadius);
  const letterSpacingCss = getLetterSpacingCss(normalized.letterSpacing);

  const [imgError, setImgError] = useState(false);
  const [processedSrc, setProcessedSrc] = useState<string>(resolvedLogoUrl);

  useEffect(() => {
    setImgError(false);
  }, [resolvedLogoUrl]);

  useEffect(() => {
    if (!resolvedLogoUrl) {
      setProcessedSrc('');
      return;
    }

    let cancelled = false;
    processLogoImageUrl(resolvedLogoUrl, {
      removeWhiteBg: normalized.removeWhiteBg,
      whiteThreshold: normalized.whiteThreshold,
      trimEmptySpace: normalized.trimEmptySpace,
      adaptDarkInk: effectiveAdaptDarkInk,
      resolution: normalized.logoResolution,
      sharpen: normalized.logoSharpen,
    }).then((nextUrl) => {
      if (!cancelled) {
        setProcessedSrc(nextUrl || resolvedLogoUrl);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    resolvedLogoUrl,
    normalized.removeWhiteBg,
    normalized.whiteThreshold,
    normalized.trimEmptySpace,
    effectiveAdaptDarkInk,
    normalized.logoResolution,
    normalized.logoSharpen,
  ]);

  const useCustomImg = Boolean(resolvedLogoUrl) && !imgError;
  const scale = normalized.logoScale;
  const fitClass = normalized.logoFit === 'cover' ? 'object-cover' : 'object-contain';

  const emblemBoxClass = isDarkEmblem
    ? `bg-gradient-to-br from-[#060B14] via-[#0E2F5E] to-[#084A3C] border border-[#34D399]/50 shadow-[0_6px_16px_-6px_rgba(6,24,48,0.75),inset_0_1px_0_rgba(255,255,255,0.08)] ${radiusClass} p-1.5`
    : bgMode === 'light'
      ? `bg-white border border-[#E0E4EC] shadow-2xs ${radiusClass} p-1.5`
      : bgMode === 'auto'
        ? `bg-[#F8FAFD] dark:bg-[#0D192D] border border-[#E0E4EC]/80 dark:border-[#22314D] ${radiusClass} p-1.5`
        : `bg-transparent border-0 ${radiusClass} p-0.5`;

  const boxSizePx = framed
    ? normalized.logoBoxSize
    : brand?.logoBoxSize
      ? Math.max(32, Math.min(52, Math.round(normalized.logoBoxSize * 0.88)))
      : undefined;
  const iconBoxStyle = boxSizePx ? { width: `${boxSizePx}px`, height: `${boxSizePx}px` } : undefined;
  const iconSizeClass = boxSizePx ? '' : framed ? 'h-11 w-11' : className;

  const titleFontPx = framed
    ? normalized.titleFontSize
    : Math.max(11, Math.min(20, Math.round(normalized.titleFontSize * 0.96)));
  const sloganFontPx = framed
    ? normalized.sloganFontSize
    : Math.max(9, Math.min(15, Math.round(normalized.sloganFontSize * 0.95)));

  const logoElement = useCustomImg ? (
    <span className="relative inline-flex shrink-0">
      <span
        style={iconBoxStyle}
        className={`inline-flex items-center justify-center overflow-hidden ${iconSizeClass} ${emblemBoxClass}`}
      >
        <img
          src={processedSrc || resolvedLogoUrl}
          alt={altText}
          onError={() => setImgError(true)}
          style={{
            transform: scale !== 100 ? `scale(${scale / 100})` : undefined,
            transformOrigin: 'center center',
          }}
          className={`h-full w-full ${fitClass} transition-transform duration-150 select-none`}
          referrerPolicy="no-referrer"
        />
      </span>
    </span>
  ) : !companyName ? (
    <span className="relative inline-flex shrink-0">
      <span
        style={iconBoxStyle}
        className={`inline-flex items-center justify-center overflow-hidden ${iconSizeClass} ${emblemBoxClass}`}
      >
        <img
          src={isDarkEmblem ? APEX_LOGO_DARK : APEX_LOGO_LIGHT}
          alt={altText}
          style={{
            transform: scale !== 100 ? `scale(${scale / 100})` : undefined,
            transformOrigin: 'center center',
          }}
          className={`h-full w-full ${fitClass} ${isDarkEmblem ? 'block' : 'block dark:hidden'}`}
          referrerPolicy="no-referrer"
        />
        {!isDarkEmblem && (
          <img
            src={APEX_LOGO_DARK}
            alt={altText}
            style={{
              transform: scale !== 100 ? `scale(${scale / 100})` : undefined,
              transformOrigin: 'center center',
            }}
            className={`h-full w-full ${fitClass} hidden dark:block`}
            referrerPolicy="no-referrer"
          />
        )}
      </span>
    </span>
  ) : (
    <span
      style={iconBoxStyle}
      className={`inline-flex ${iconSizeClass || (framed ? 'h-11 w-11' : 'h-10 w-10')} items-center justify-center ${radiusClass} bg-gradient-to-br from-[#060B14] via-[#123A72] to-[#0B6652] border border-[#34D399]/45 text-[#6EE7B7] font-black text-sm tracking-wider shrink-0`}
    >
      {displayName.slice(0, 2).toUpperCase()}
    </span>
  );

  if (framed) {
    const outerFrameClass =
      'rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-[#132038] text-slate-900 dark:text-slate-100 shadow-2xs';

    return (
      <div className={`${outerFrameClass} px-3 py-2.5 flex items-center gap-3 text-left`}>
        {logoElement}
        {showText && (displayName || resolvedBadge || resolvedSloganText) && (
          <div className="min-w-0 flex-1 leading-[1.3]">
            {(displayName || resolvedBadge) && (
              <div className="flex items-center gap-2 min-w-0">
                {displayName && (
                  <span
                    style={{ fontSize: `${titleFontPx}px`, letterSpacing: letterSpacingCss }}
                    className="font-black leading-[1.3] py-[1px] truncate text-slate-900 dark:text-teal-300"
                  >
                    {displayName}
                  </span>
                )}
                {resolvedBadge && (
                  <span className="inline-flex items-center rounded-md border border-teal-200 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider shrink-0 text-teal-700 dark:text-teal-300">
                    {resolvedBadge}
                  </span>
                )}
              </div>
            )}
            {resolvedSloganText && (
              <div
                style={{ fontSize: `${sloganFontPx}px` }}
                className={`${displayName || resolvedBadge ? 'mt-0.5' : ''} font-semibold leading-[1.35] py-[1px] tracking-[0.01em] truncate text-slate-500 dark:text-slate-300`}
              >
                {resolvedSloganText}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <span className="inline-flex items-center gap-2.5 shrink-0 min-w-0">
      {logoElement}
      {showText && (displayName || resolvedBadge || effectiveSubtitle) && (
        <span className="flex flex-col leading-[1.3] text-left min-w-0">
          {(displayName || resolvedBadge) && (
            <span className="flex items-center gap-1.5 min-w-0">
              {displayName && (
                <span
                  style={{ fontSize: `${titleFontPx}px`, letterSpacing: letterSpacingCss }}
                  className="font-black leading-[1.35] py-[1px] text-[#0B1F40] dark:text-[#F1F3F8] truncate"
                >
                  {displayName}
                </span>
              )}
              {resolvedBadge && (
                <span className="inline-flex items-center rounded border border-[#8C6A12]/35 dark:border-[#D4A437]/40 px-1 py-0.5 text-[8px] font-extrabold uppercase tracking-wider text-[#8C6A12] dark:text-[#D4A437] shrink-0">
                  {resolvedBadge}
                </span>
              )}
            </span>
          )}
          {effectiveSubtitle && (
            <span
              style={{ fontSize: `${sloganFontPx}px` }}
              className={`font-semibold leading-[1.35] py-[1px] text-[#8C6A12] dark:text-[#D4A437] truncate`}
            >
              {effectiveSubtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
