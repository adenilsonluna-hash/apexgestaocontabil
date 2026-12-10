import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAiParamsDirective,
  clampAiMaxOutputTokens,
  clampAiTemperature,
  DEFAULT_AI_MAX_OUTPUT_TOKENS,
  DEFAULT_AI_TEMPERATURE,
  estimateWhatsappLengthFromTokens,
  getCreativityProfile,
  normalizeAiGenerationParams,
  supportsDirectSamplingConfig,
} from './crmAiParams';

test('clampAiTemperature clamps range [0, 1.5] and rounds to 1 decimal', () => {
  assert.equal(clampAiTemperature(-0.5), 0);
  assert.equal(clampAiTemperature(2.4), 1.5);
  assert.equal(clampAiTemperature(0.64), 0.6);
  assert.equal(clampAiTemperature(0.66), 0.7);
  assert.equal(clampAiTemperature(undefined), DEFAULT_AI_TEMPERATURE);
  assert.equal(clampAiTemperature('invalid'), DEFAULT_AI_TEMPERATURE);
});

test('clampAiMaxOutputTokens clamps range [64, 2048] to integer', () => {
  assert.equal(clampAiMaxOutputTokens(10), 64);
  assert.equal(clampAiMaxOutputTokens(5000), 2048);
  assert.equal(clampAiMaxOutputTokens(256.4), 256);
  assert.equal(clampAiMaxOutputTokens(undefined), DEFAULT_AI_MAX_OUTPUT_TOKENS);
});

test('getCreativityProfile maps temperature bands cleanly', () => {
  assert.equal(getCreativityProfile(0.1).id, 'precise');
  assert.equal(getCreativityProfile(0.6).id, 'balanced');
  assert.equal(getCreativityProfile(1.0).id, 'creative');
  assert.equal(getCreativityProfile(1.4).id, 'expressive');
});

test('estimateWhatsappLengthFromTokens returns proportional word estimates and bands', () => {
  const short = estimateWhatsappLengthFromTokens(160);
  const medium = estimateWhatsappLengthFromTokens(320);
  const long = estimateWhatsappLengthFromTokens(1200);
  assert.ok(short.approxWords < medium.approxWords);
  assert.ok(medium.approxWords < long.approxWords);
  assert.equal(short.label, 'Curta (1–2 parágrafos)');
  assert.equal(medium.label, 'Média (ideal WhatsApp)');
  assert.equal(long.label, 'Longa / Completa');
});

test('buildAiParamsDirective embeds calibrated temperature and token guidance', () => {
  const params = normalizeAiGenerationParams({ temperature: 0.2, maxOutputTokens: 160 });
  const directive = buildAiParamsDirective(params);
  assert.ok(directive.includes('Temperatura 0.2'));
  assert.ok(directive.includes('160 tokens'));
  assert.ok(directive.includes('factual'));
});

test('supportsDirectSamplingConfig disables direct temperature on Gemini 4 models and enables it on gemini-3.1-flash-lite', () => {
  assert.equal(supportsDirectSamplingConfig('gemini-4-hydrogen'), false);
  assert.equal(supportsDirectSamplingConfig('gemini-4-neon'), false);
  assert.equal(supportsDirectSamplingConfig('gemini-3.1-flash-lite'), true);
});
