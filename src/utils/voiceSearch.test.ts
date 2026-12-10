import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanVoiceTranscript,
  extractTranscriptFromSpeechEvent,
  getSpeechRecognitionConstructor,
  isVoiceSearchSupported,
  mapSpeechRecognitionError,
  parseVoiceSearchCommand,
  type BrowserSpeechRecognitionConstructor,
  type BrowserSpeechRecognitionEvent,
} from './voiceSearch';

test('detects standard SpeechRecognition, webkitSpeechRecognition, and unsupported environments', () => {
  const FakeCtor = (class {}) as unknown as BrowserSpeechRecognitionConstructor;
  assert.equal(getSpeechRecognitionConstructor({ SpeechRecognition: FakeCtor }), FakeCtor);
  assert.equal(isVoiceSearchSupported({ SpeechRecognition: FakeCtor }), true);

  assert.equal(getSpeechRecognitionConstructor({ webkitSpeechRecognition: FakeCtor }), FakeCtor);
  assert.equal(isVoiceSearchSupported({ webkitSpeechRecognition: FakeCtor }), true);

  assert.equal(getSpeechRecognitionConstructor({}), null);
  assert.equal(isVoiceSearchSupported({}), false);
});

test('parseVoiceSearchCommand extracts category filter and cleans punctuation for client and document commands', () => {
  const clientCmd = parseVoiceSearchCommand('Buscar cliente Empresa Modelo.');
  assert.equal(clientCmd.action, 'search');
  assert.equal(clientCmd.categoryFilter, 'cliente');
  assert.equal(clientCmd.categoryLabel, 'Clientes');
  assert.equal(clientCmd.query, 'Empresa Modelo');

  const docCmd = parseVoiceSearchCommand('Pesquisar documento alvará de funcionamento?');
  assert.equal(docCmd.action, 'search');
  assert.equal(docCmd.categoryFilter, 'documento');
  assert.equal(docCmd.categoryLabel, 'Documentos');
  assert.equal(docCmd.query, 'alvará de funcionamento');

  const docDasCmd = parseVoiceSearchCommand('Pesquisar documento DAS.');
  assert.equal(docDasCmd.action, 'search');
  assert.equal(docDasCmd.categoryFilter, 'documento');
  assert.equal(docDasCmd.query, 'DAS');

  const clientDanielCmd = parseVoiceSearchCommand('Buscar cliente Daniel Silva.');
  assert.equal(clientDanielCmd.action, 'search');
  assert.equal(clientDanielCmd.categoryFilter, 'cliente');
  assert.equal(clientDanielCmd.query, 'Daniel Silva');

  const contractCmd = parseVoiceSearchCommand('Abrir contrato 2026!');
  assert.equal(contractCmd.action, 'search');
  assert.equal(contractCmd.categoryFilter, 'contrato');
  assert.equal(contractCmd.query, '2026');

  const plainDictation = parseVoiceSearchCommand('  Guia DAS novembro. ');
  assert.equal(plainDictation.action, 'search');
  assert.equal(plainDictation.categoryFilter, null);
  assert.equal(plainDictation.query, 'Guia DAS novembro');

  const clearCmd = parseVoiceSearchCommand('limpar busca.');
  assert.equal(clearCmd.action, 'clear');
  assert.equal(clearCmd.query, '');
  assert.equal(clearCmd.categoryFilter, 'todos');
});

test('cleanVoiceTranscript trims excess spaces and trailing punctuation', () => {
  assert.equal(cleanVoiceTranscript('  TechNova   Ltda... '), 'TechNova Ltda');
});

test('extractTranscriptFromSpeechEvent combines final and interim speech segments', () => {
  const fakeEvent: BrowserSpeechRecognitionEvent = {
    resultIndex: 0,
    results: {
      length: 2,
      0: {
        isFinal: true,
        length: 1,
        0: { transcript: 'Buscar cliente', confidence: 0.96 },
      },
      1: {
        isFinal: false,
        length: 1,
        0: { transcript: 'Empresa Modelo', confidence: 0.82 },
      },
    },
  };

  const extracted = extractTranscriptFromSpeechEvent(fakeEvent);
  assert.equal(extracted.finalTranscript, 'Buscar cliente');
  assert.equal(extracted.interimTranscript, 'Empresa Modelo');
  assert.equal(extracted.combinedTranscript, 'Buscar cliente Empresa Modelo');
});

test('mapSpeechRecognitionError returns clear pt-BR messages and silences aborted', () => {
  assert.ok(mapSpeechRecognitionError('not-allowed').includes('Permissão de microfone negada'));
  assert.ok(mapSpeechRecognitionError('audio-capture').includes('Nenhum microfone'));
  assert.ok(mapSpeechRecognitionError('no-speech').includes('Nenhuma fala detectada'));
  assert.ok(mapSpeechRecognitionError('unsupported').includes('Web Speech API'));
  assert.equal(mapSpeechRecognitionError('aborted'), '');
});
