import test from 'node:test';
import assert from 'node:assert/strict';
import { findCue, formatTime } from '../src/web/shared/cues.js';

const CUES = [{ start: 1, end: 2, text: 'a' }, { start: 3, end: 4, text: 'b' }];

test('findCue acha a fala certa', () => {
  assert.equal(findCue(CUES, 3.5, 0).text, 'b');
  assert.equal(findCue(CUES, 1, 0).text, 'a');
  assert.equal(findCue(CUES, 2.5, 0), null);
  assert.equal(findCue(CUES, 0, 0), null);
  assert.equal(findCue(CUES, 10, 0), null);
  assert.equal(findCue([], 1, 0), null);
});

test('findCue aplica atraso', () => {
  assert.equal(findCue(CUES, 3.5, 1), null);         // procura 2.5
  assert.equal(findCue(CUES, 3.5, -0.5).text, 'b');  // procura 4.0
});

test('findCue com falas sobrepostas', () => {
  const cues = [{ start: 1, end: 10, text: 'longa' }, { start: 2, end: 3, text: 'curta' }];
  assert.equal(findCue(cues, 2.5, 0).text, 'curta');
  assert.equal(findCue(cues, 5, 0).text, 'longa');
});

test('formatTime', () => {
  assert.equal(formatTime(59), '0:59');
  assert.equal(formatTime(123.9), '2:03');
  assert.equal(formatTime(3723), '1:02:03');
  assert.equal(formatTime(-5), '0:00');
  assert.equal(formatTime(NaN), '0:00');
});

test('nextSyncCue: fala com palavras depois de um silêncio', async () => {
  const { nextSyncCue } = await import('../src/web/shared/cues.js');
  const cues = [
    { start: 10, end: 12, text: 'Primeira fala aqui' },
    { start: 12.2, end: 13, text: 'Logo depois' },       // sem silêncio antes
    { start: 15, end: 16, text: '♪ ♪' },                  // música
    { start: 18, end: 19, text: '[RISOS]' },              // efeito
    { start: 21, end: 22, text: 'Sim.' },                 // uma palavra só
    { start: 25, end: 27, text: 'Agora sim,\nboa para sincronizar' },
  ];
  assert.equal(nextSyncCue(cues, 0).start, 10);
  assert.equal(nextSyncCue(cues, 10).start, 25);
  assert.equal(nextSyncCue(cues, 25), null);
  // Sem nenhuma depois de silêncio: a primeira com palavras.
  assert.equal(nextSyncCue([{ start: 1, end: 5, text: 'a b' }, { start: 5.1, end: 6, text: 'c d' }], 1).start, 5.1);
});

test('syncOffset: atraso que põe a fala no instante ouvido, descontando a reação', async () => {
  const { syncOffset } = await import('../src/web/shared/cues.js');
  assert.equal(syncOffset({ start: 100 }, 103.3, 0.3), 3);
  assert.equal(syncOffset({ start: 100 }, 95.04, 0.3), -5.3);
  assert.equal(syncOffset({ start: 100 }, 100.3, 0.3), 0);
});

test('nextSyncCue: não espera mais de um minuto e pula trecho cantado', async () => {
  const { nextSyncCue } = await import('../src/web/shared/cues.js');
  const conversa = [];
  for (let t = 10; t < 300; t += 2) conversa.push({ start: t, end: t + 1.8, text: 'fala ' + t }); // sem pausas
  conversa.push({ start: 302, end: 303, text: 'depois do silêncio' });
  assert.equal(nextSyncCue(conversa, 0).start, 10, 'a primeira não tem fala antes');
  assert.equal(nextSyncCue(conversa, 10).start, 12, 'sem pausa no próximo minuto: a primeira com palavras');
  const cantada = [{ start: 5, end: 6, text: '♪ la la la' }, { start: 10, end: 11, text: 'Agora falando' }];
  assert.equal(nextSyncCue(cantada, 0).start, 10);
});
