import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampLogoBoxSize,
  clampSloganFontSize,
  clampTitleFontSize,
  clampWhiteThreshold,
  DEFAULT_APEX_SLOGAN,
  formatSloganText,
  getLetterSpacingCss,
  getLogoRadiusClass,
  getLogoResolutionPx,
  normalizeBrandSettings,
  normalizeLetterSpacing,
  normalizeLogoRadius,
  normalizeLogoResolution,
  normalizeSloganCase,
  processLogoRgbaPixels,
  resolveClientBrand,
  resolveDocumentSlogan,
  resolveOfficeBrand,
  resolveOfficeDocumentBrand,
} from './brandMedia';

test('normalizeSloganCase returns valid mode or falls back to normal', () => {
  assert.equal(normalizeSloganCase(undefined), 'normal');
  assert.equal(normalizeSloganCase('invalid'), 'normal');
  assert.equal(normalizeSloganCase('normal'), 'normal');
  assert.equal(normalizeSloganCase('uppercase'), 'uppercase');
  assert.equal(normalizeSloganCase('lowercase'), 'lowercase');
  assert.equal(normalizeSloganCase('capitalize'), 'capitalize');
});

test('formatSloganText handles normal, uppercase, lowercase, and capitalize modes', () => {
  assert.equal(formatSloganText('  Contabilidade & Gestão  ', 'normal'), 'Contabilidade & Gestão');
  assert.equal(formatSloganText('Contabilidade & Gestão', 'uppercase'), 'CONTABILIDADE & GESTÃO');
  assert.equal(formatSloganText('Contabilidade & Gestão', 'lowercase'), 'contabilidade & gestão');
  assert.equal(formatSloganText('contabilidade & gestão ágil', 'capitalize'), 'Contabilidade & Gestão Ágil');
  assert.equal(formatSloganText('   ', 'uppercase'), '');
});

test('resolveOfficeBrand and resolveClientBrand apply sloganCase consistently', () => {
  const baseProvider = {
    nome: 'APEX',
    contador: 'Resp',
    cpf: '',
    contato: '',
    email: '',
    cidade: '',
    endereco: '',
    pixTipo: '',
    pixChave: '',
    pixNome: '',
  };

  const officeUpper = resolveOfficeBrand({
    ...baseProvider,
    brand: {
      slogan: 'Inteligência Empresarial',
      sloganCase: 'uppercase',
    },
  });
  assert.equal(officeUpper.slogan, 'INTELIGÊNCIA EMPRESARIAL');
  assert.equal(officeUpper.sloganCase, 'uppercase');

  const officeLower = resolveOfficeBrand({
    ...baseProvider,
    brand: {
      slogan: 'Inteligência Empresarial',
      sloganCase: 'lowercase',
    },
  });
  assert.equal(officeLower.slogan, 'inteligência empresarial');
  assert.equal(officeLower.sloganCase, 'lowercase');

  const officeDefault = resolveOfficeBrand(baseProvider);
  assert.equal(officeDefault.slogan, DEFAULT_APEX_SLOGAN);
  assert.equal(officeDefault.sloganCase, 'normal');

  const clientBrand = resolveClientBrand({
    id: 'c1',
    nome: 'Cliente X',
    brand: {
      slogan: 'Soluções Digitais',
      sloganCase: 'lowercase',
    },
  });
  assert.equal(clientBrand.slogan, 'soluções digitais');
  assert.equal(clientBrand.sloganCase, 'lowercase');

  const normalized = normalizeBrandSettings({
    slogan: 'Minha Empresa',
    sloganCase: 'capitalize',
  });
  assert.equal(normalized.sloganCase, 'capitalize');
  assert.equal(normalized.removeWhiteBg, true);
  assert.equal(normalized.whiteThreshold, 228);
  assert.equal(normalized.logoBg, 'dark_emblem');
});

test('normalizeBrandSettings migrates legacy untouched white card default to dark_emblem while preserving explicit choices', () => {
  const legacyUntouched = normalizeBrandSettings({
    logoUrl: '/assets/aistudio/logomarca_d54a5fc5.jpg',
    logoBg: 'light',
  });
  assert.equal(legacyUntouched.logoBg, 'dark_emblem');
  assert.equal(legacyUntouched.removeWhiteBg, true);

  const explicitLightNoRemove = normalizeBrandSettings({
    logoUrl: '/assets/aistudio/logomarca_d54a5fc5.jpg',
    logoBg: 'light',
    removeWhiteBg: false,
    whiteThreshold: 245,
  });
  assert.equal(explicitLightNoRemove.logoBg, 'light');
  assert.equal(explicitLightNoRemove.removeWhiteBg, false);
  assert.equal(explicitLightNoRemove.whiteThreshold, 245);
});

test('clampWhiteThreshold enforces valid bounds 180..250', () => {
  assert.equal(clampWhiteThreshold(undefined), 228);
  assert.equal(clampWhiteThreshold(100), 180);
  assert.equal(clampWhiteThreshold(260), 250);
  assert.equal(clampWhiteThreshold(215), 215);
});

test('processLogoRgbaPixels removes white background, trims empty space, and lifts dark ink without altering gold', () => {
  // 4x4 RGBA image: outer border white (255,255,255), center 2x2 has navy pixel (11,31,64) and gold pixel (212,164,55)
  const w = 4;
  const h = 4;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    src[i * 4] = 255;
    src[i * 4 + 1] = 255;
    src[i * 4 + 2] = 255;
    src[i * 4 + 3] = 255;
  }
  // (1,1) = deep navy
  const navyIdx = (1 * w + 1) * 4;
  src[navyIdx] = 11;
  src[navyIdx + 1] = 31;
  src[navyIdx + 2] = 64;
  src[navyIdx + 3] = 255;

  // (2,1) = brand gold
  const goldIdx = (1 * w + 2) * 4;
  src[goldIdx] = 212;
  src[goldIdx + 1] = 164;
  src[goldIdx + 2] = 55;
  src[goldIdx + 3] = 255;

  const trimmed = processLogoRgbaPixels(src, w, h, {
    removeWhiteBg: true,
    whiteThreshold: 228,
    trimEmptySpace: true,
    adaptDarkInk: true,
  });

  // Should trim outer white border
  assert.ok(trimmed.width <= w);
  assert.ok(trimmed.height <= h);

  // Untrimmed run to inspect exact pixel transforms
  const exact = processLogoRgbaPixels(src, w, h, {
    removeWhiteBg: true,
    whiteThreshold: 228,
    trimEmptySpace: false,
    adaptDarkInk: true,
  });
  // Corner white pixel became transparent
  assert.equal(exact.data[3], 0);
  // Navy pixel became bright platinum while remaining opaque
  assert.equal(exact.data[navyIdx + 3], 255);
  assert.ok(exact.data[navyIdx] > 180 && exact.data[navyIdx + 2] > 200);
  // Warm gold pixel preserved its golden RGB values
  assert.equal(exact.data[goldIdx], 212);
  assert.equal(exact.data[goldIdx + 1], 164);
  assert.equal(exact.data[goldIdx + 2], 55);
});

test('resolveBrandDisplayLockup never shows APEX to the right of the logo and supports editable two-line text', async () => {
  const {
    DEFAULT_APEX_LOGO_PATH,
    DEFAULT_APEX_SLOGAN,
    DEFAULT_APEX_TITLE,
    resolveBrandDisplayLockup,
  } = await import('./brandMedia');

  assert.equal(DEFAULT_APEX_TITLE, 'GESTÃO');
  assert.equal(DEFAULT_APEX_SLOGAN, 'Contábil Inteligente');

  const defaultOffice = resolveBrandDisplayLockup({
    logoUrl: DEFAULT_APEX_LOGO_PATH,
    fallbackName: 'APEX',
  });
  assert.equal(defaultOffice.usesEmbeddedApexIcon, true);
  assert.equal(defaultOffice.title, 'GESTÃO');
  assert.equal(defaultOffice.badge, '');
  assert.equal(defaultOffice.title.toUpperCase().includes('APEX'), false);

  const customLogoWithApexFallback = resolveBrandDisplayLockup({
    logoUrl: 'data:image/png;base64,abc',
    fallbackName: 'APEX',
  });
  assert.equal(customLogoWithApexFallback.title, 'GESTÃO');
  assert.equal(customLogoWithApexFallback.title.toUpperCase().includes('APEX'), false);

  const customEditableTitle = resolveBrandDisplayLockup({
    brandTitle: 'GESTÃO CONTÁBIL',
    logoUrl: DEFAULT_APEX_LOGO_PATH,
  });
  assert.equal(customEditableTitle.title, 'GESTÃO CONTÁBIL');

  const clearedEditableTitle = resolveBrandDisplayLockup({
    brandTitle: '',
    logoUrl: DEFAULT_APEX_LOGO_PATH,
  });
  assert.equal(clearedEditableTitle.title, '');

  const clientEntity = resolveBrandDisplayLockup({
    companyName: 'Alfa Engenharia Ltda',
    logoUrl: '',
  });
  assert.equal(clientEntity.usesEmbeddedApexIcon, false);
  assert.equal(clientEntity.title, 'Alfa Engenharia Ltda');

  const clientCustomTitle = resolveBrandDisplayLockup({
    brandTitle: 'ALFA',
    companyName: 'Alfa Engenharia Ltda',
    logoUrl: '',
  });
  assert.equal(clientCustomTitle.title, 'ALFA');
});

test('resolveOfficeBrand migrates untouched legacy default slogan to GESTÃO / Contábil Inteligente while keeping custom slogans', () => {
  const baseProvider = {
    nome: 'Escritório',
    contador: 'Resp',
    cpf: '',
    contato: '',
    email: '',
    cidade: '',
    endereco: '',
    pixTipo: '',
    pixChave: '',
    pixNome: '',
  };

  const migrated = resolveOfficeBrand({
    ...baseProvider,
    brand: {
      logoUrl: '/assets/aistudio/logomarca_d54a5fc5.jpg',
      slogan: 'Inteligência Empresarial',
    },
  });
  assert.equal(migrated.title, 'GESTÃO');
  assert.equal(migrated.slogan, 'Contábil Inteligente');

  const custom = resolveOfficeBrand({
    ...baseProvider,
    brand: {
      title: 'CONTABILIDADE',
      slogan: 'Soluções Fiscais',
    },
  });
  assert.equal(custom.title, 'CONTABILIDADE');
  assert.equal(custom.slogan, 'Soluções Fiscais');
});

test('brand typography, icon box size, resolution, radius and letter-spacing helpers enforce safe bounds', () => {
  assert.equal(clampLogoBoxSize(undefined), 44);
  assert.equal(clampLogoBoxSize(10), 36);
  assert.equal(clampLogoBoxSize(120), 68);
  assert.equal(clampLogoBoxSize(52), 52);

  assert.equal(clampTitleFontSize(undefined), 14);
  assert.equal(clampTitleFontSize(4), 11);
  assert.equal(clampTitleFontSize(40), 22);
  assert.equal(clampTitleFontSize(18), 18);

  assert.equal(clampSloganFontSize(undefined), 11);
  assert.equal(clampSloganFontSize(2), 9);
  assert.equal(clampSloganFontSize(30), 16);
  assert.equal(clampSloganFontSize(13), 13);

  assert.equal(normalizeLogoResolution(undefined), 'hd');
  assert.equal(normalizeLogoResolution('ultra'), 'ultra');
  assert.equal(getLogoResolutionPx('padrao'), 480);
  assert.equal(getLogoResolutionPx('hd'), 960);
  assert.equal(getLogoResolutionPx('ultra'), 1600);

  assert.equal(normalizeLogoRadius('circular'), 'circular');
  assert.equal(getLogoRadiusClass('quadrado'), 'rounded-md');
  assert.equal(getLogoRadiusClass('arredondado'), 'rounded-xl');
  assert.equal(getLogoRadiusClass('circular'), 'rounded-full');

  assert.equal(normalizeLetterSpacing('amplo'), 'amplo');
  assert.equal(getLetterSpacingCss('compacto'), '0em');
  assert.equal(getLetterSpacingCss('normal'), '0.06em');
  assert.equal(getLetterSpacingCss('amplo'), '0.14em');

  const normalized = normalizeBrandSettings({
    logoResolution: 'ultra',
    logoRadius: 'circular',
    logoBoxSize: 56,
    titleFontSize: 18,
    sloganFontSize: 13,
    letterSpacing: 'amplo',
    logoSharpen: true,
  });
  assert.equal(normalized.logoResolution, 'ultra');
  assert.equal(normalized.logoRadius, 'circular');
  assert.equal(normalized.logoBoxSize, 56);
  assert.equal(normalized.titleFontSize, 18);
  assert.equal(normalized.sloganFontSize, 13);
  assert.equal(normalized.letterSpacing, 'amplo');
  assert.equal(normalized.logoSharpen, true);
});

test('processLogoRgbaPixels supports optional sharpen filter without corrupting alpha', () => {
  const w = 3;
  const h = 3;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    src[i * 4] = 80;
    src[i * 4 + 1] = 100;
    src[i * 4 + 2] = 120;
    src[i * 4 + 3] = 255;
  }
  // Brighter center pixel to create edge contrast
  const center = 4 * 4;
  src[center] = 180;
  src[center + 1] = 180;
  src[center + 2] = 180;

  const out = processLogoRgbaPixels(src, w, h, {
    removeWhiteBg: false,
    trimEmptySpace: false,
    adaptDarkInk: false,
    sharpen: true,
  });
  assert.equal(out.width, 3);
  assert.equal(out.height, 3);
  assert.ok(out.data[center] > 180, 'sharpen should boost center contrast');
  assert.equal(out.data[center + 3], 255);
});

test('resolveDocumentSlogan and resolveOfficeDocumentBrand render Gestão Contábil Inteligente in documents without duplicating Gestão', () => {
  assert.equal(resolveDocumentSlogan('Contábil Inteligente'), 'Gestão Contábil Inteligente');
  assert.equal(resolveDocumentSlogan('CONTÁBIL INTELIGENTE'), 'GESTÃO CONTÁBIL INTELIGENTE');
  assert.equal(resolveDocumentSlogan('contábil inteligente'), 'gestão contábil inteligente');
  assert.equal(resolveDocumentSlogan('Gestão Contábil Inteligente'), 'Gestão Contábil Inteligente');
  assert.equal(resolveDocumentSlogan('Soluções Fiscais'), 'Soluções Fiscais');

  const docBrand = resolveOfficeDocumentBrand({
    nome: 'APEX Inteligência Empresarial',
    contador: 'Adenilson',
    cpf: '',
    contato: '',
    email: '',
    cidade: '',
    endereco: '',
    pixTipo: '',
    pixChave: '',
    pixNome: '',
  });
  assert.equal(docBrand.slogan, 'Gestão Contábil Inteligente');
});



