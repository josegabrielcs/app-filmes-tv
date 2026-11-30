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
