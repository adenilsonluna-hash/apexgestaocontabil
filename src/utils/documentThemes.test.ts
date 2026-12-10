import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DOCUMENT_THEME_ID,
  DOCUMENT_THEME_LIST,
  DOCUMENT_THEMES,
  normalizeDocumentThemeId,
  resolveDocumentTheme,
} from './documentThemes';

test('all professional document models use a crisp white page background', () => {
  assert.ok(DOCUMENT_THEME_LIST.length >= 6, 'expected at least 6 professional document models');
  for (const theme of DOCUMENT_THEME_LIST) {
    assert.deepEqual(
      theme.pageBg,
      [255, 255, 255],
      `Theme "${theme.id}" must have pure white pageBg`,
    );
    assert.equal(theme.css.pageBg, '#FFFFFF', `Theme "${theme.id}" must have #FFFFFF CSS bg`);
  }
});

test('normalizeDocumentThemeId preserves legacy colorido and branco and falls back safely', () => {
  assert.equal(normalizeDocumentThemeId('colorido'), 'colorido');
  assert.equal(normalizeDocumentThemeId('branco'), 'branco');
  assert.equal(normalizeDocumentThemeId('auditoria_esmeralda'), 'auditoria_esmeralda');
  assert.equal(normalizeDocumentThemeId('juridico_grafite'), 'juridico_grafite');
  assert.equal(normalizeDocumentThemeId('corporativo_bordo'), 'corporativo_bordo');
  assert.equal(normalizeDocumentThemeId('unknown-theme'), DEFAULT_DOCUMENT_THEME_ID);
  assert.equal(normalizeDocumentThemeId(undefined), DEFAULT_DOCUMENT_THEME_ID);
});

test('resolveDocumentTheme returns complete theme definition for every registered id', () => {
  for (const id of Object.keys(DOCUMENT_THEMES)) {
    const resolved = resolveDocumentTheme(id);
    assert.equal(resolved.id, id);
    assert.ok(resolved.name.length > 4);
    assert.ok(resolved.description.length > 10);
  }
});
