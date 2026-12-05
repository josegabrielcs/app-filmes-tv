import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, applyCommand, applyStatus, withTvConnected, loadCommandFor } from '../src/server/session.js';

const PLAY = { type: 'play', movieId: 'm1', title: 'Filme', subtitleId: 'file:a.srt', offset: 1, startAt: 120 };

function playing() {
  const s = applyCommand(initialState(), PLAY).state;
  return applyStatus(s, { position: 120, duration: 6000, paused: false });
}

test('estado inicial', () => {
  assert.deepEqual(initialState(), {
    movieId: null, title: null, position: 0, duration: 0, paused: true, subtitleId: null, offset: 0, offsets: {}, tvConnected: false, sync: null,
  });
});

test('play define o filme e manda load para a TV', () => {
  const { state, toTv } = applyCommand(initialState(), PLAY);
  assert.equal(state.movieId, 'm1');
  assert.equal(state.title, 'Filme');
  assert.equal(state.position, 120);
  assert.equal(state.paused, false);
  assert.equal(state.subtitleId, 'file:a.srt');
  assert.equal(state.offset, 1);
  assert.deepEqual(toTv, { type: 'load', movieId: 'm1', subtitleId: 'file:a.srt', offset: 1, startAt: 120 });
});

test('play sem legenda nem início usa padrões', () => {
  const { state, toTv } = applyCommand(initialState(), { type: 'play', movieId: 'm1' });
  assert.deepEqual(toTv, { type: 'load', movieId: 'm1', subtitleId: null, offset: 0, startAt: 0 });
  assert.equal(state.position, 0);
});

test('toggle inverte pausa', () => {
  const r1 = applyCommand(playing(), { type: 'toggle' });
  assert.equal(r1.state.paused, true);
  assert.deepEqual(r1.toTv, { type: 'pause' });
  const r2 = applyCommand(r1.state, { type: 'toggle' });
  assert.equal(r2.state.paused, false);
  assert.deepEqual(r2.toTv, { type: 'resume' });
});

test('seek limita ao intervalo do filme', () => {
  assert.deepEqual(applyCommand(playing(), { type: 'seek', to: 300 }).toTv, { type: 'seek', to: 300 });
  assert.equal(applyCommand(playing(), { type: 'seek', to: 9999 }).state.position, 6000);
  assert.equal(applyCommand(playing(), { type: 'seek', to: -5 }).state.position, 0);
});

test('seekBy não passa do fim nem do começo', () => {
  const s = applyStatus(playing(), { position: 5, duration: 6000, paused: false });
  assert.deepEqual(applyCommand(s, { type: 'seekBy', delta: -10 }).toTv, { type: 'seek', to: 0 });
  const end = applyStatus(playing(), { position: 5995, duration: 6000, paused: false });
  assert.deepEqual(applyCommand(end, { type: 'seekBy', delta: 10 }).toTv, { type: 'seek', to: 6000 });
  assert.deepEqual(applyCommand(playing(), { type: 'seekBy', delta: 10 }).toTv, { type: 'seek', to: 130 });
});

test('seek antes de a TV informar a duração só limita no começo', () => {
  const s = applyCommand(initialState(), PLAY).state;
  assert.deepEqual(applyCommand(s, { type: 'seekBy', delta: 30 }).toTv, { type: 'seek', to: 150 });
});

test('setSubtitle troca a legenda', () => {
  const { state, toTv } = applyCommand(playing(), { type: 'setSubtitle', subtitleId: null });
  assert.equal(state.subtitleId, null);
  assert.deepEqual(toTv, { type: 'subtitle', subtitleId: null, offset: 0 });
});

test('setOffset arredonda para 0.5', () => {
  const a = applyCommand(playing(), { type: 'setOffset', offset: 0.74 });
  assert.equal(a.state.offset, 0.7);
  assert.deepEqual(a.toTv, { type: 'offset', offset: 0.7 });
  assert.equal(applyCommand(playing(), { type: 'setOffset', offset: -1.25 }).state.offset, -1.3);
  assert.equal(applyCommand(playing(), { type: 'setOffset', offset: 0.1 + 0.2 }).state.offset, 0.3);
  assert.equal(applyCommand(playing(), { type: 'setOffset', offset: 5000 }).state.offset, 600);
});

test('stop limpa o filme', () => {
  const { state, toTv } = applyCommand(playing(), { type: 'stop' });
  assert.equal(state.movieId, null);
  assert.equal(state.title, null);
  assert.deepEqual(toTv, { type: 'stop' });
});

test('sem filme, comandos não fazem nada', () => {
  const s = initialState();
  for (const cmd of [{ type: 'toggle' }, { type: 'seek', to: 1 }, { type: 'seekBy', delta: 1 },
    { type: 'setSubtitle', subtitleId: 'x' }, { type: 'setOffset', offset: 1 }]) {
    const r = applyCommand(s, cmd);
    assert.deepEqual(r.state, s, cmd.type);
    assert.equal(r.toTv, null, cmd.type);
  }
});

test('comando desconhecido ou inválido não muda nada', () => {
  const s = playing();
  for (const cmd of [{ type: 'explodir' }, null, {}, { type: 'seek', to: 'abc' }, { type: 'play' }]) {
    const r = applyCommand(s, cmd);
    assert.deepEqual(r.state, s);
    assert.equal(r.toTv, null);
  }
});

test('status da TV vira a verdade', () => {
  const s = applyStatus(playing(), { position: 200, duration: 5000, paused: true });
  assert.equal(s.position, 200);
  assert.equal(s.duration, 5000);
  assert.equal(s.paused, true);
});

test('status sem filme é ignorado', () => {
  assert.deepEqual(applyStatus(initialState(), { position: 10, duration: 100, paused: false }), initialState());
});

test('withTvConnected', () => {
  assert.equal(withTvConnected(initialState(), true).tvConnected, true);
});

test('TV que reconecta recebe load na posição atual', () => {
  assert.equal(loadCommandFor(initialState()), null);
  const s = applyStatus(applyCommand(playing(), { type: 'setOffset', offset: 2 }).state, { position: 1234, duration: 6000, paused: false });
  assert.deepEqual(loadCommandFor(s), { type: 'load', movieId: 'm1', subtitleId: 'file:a.srt', offset: 2, startAt: 1234 });
});

test('comando sem TV ainda muda o estado', () => {
  const { state } = applyCommand(initialState(), PLAY);
  assert.equal(state.tvConnected, false);
  assert.equal(state.movieId, 'm1');
});

test('stop de outro filme é ignorado', () => {
  const r = applyCommand(playing(), { type: 'stop', movieId: 'outro' });
  assert.equal(r.state.movieId, 'm1');
  assert.equal(r.toTv, null);
  assert.equal(applyCommand(playing(), { type: 'stop', movieId: 'm1' }).state.movieId, null);
});

test('sincronização pela fala: comandos vão para a TV e o status traz a fala esperada', () => {
  for (const type of ['syncStart', 'syncNext', 'syncHeard', 'syncCancel']) {
    const r = applyCommand(playing(), { type });
    assert.deepEqual(r.toTv, { type });
  }
  assert.equal(applyCommand(initialState(), { type: 'syncStart' }).toTv, null); // sem filme
  let s = applyStatus(playing(), { sync: { text: 'Olá' } });
  assert.deepEqual(s.sync, { text: 'Olá' });
  assert.deepEqual(applyStatus(s, { position: 10 }).sync, { text: 'Olá' }, 'status sem sync mantém');
  assert.equal(applyStatus(s, { sync: null }).sync, null);
  assert.deepEqual(applyStatus(s, { sync: 42 }).sync, { text: 'Olá' }, 'valor inválido é ignorado');
  s = applyCommand(s, { type: 'stop' }).state;
  assert.equal(s.sync, null);
});

test('nudgeOffset soma ao atraso atual: toques seguidos não se perdem', () => {
  let s = playing();
  for (let i = 0; i < 3; i++) s = applyCommand(s, { type: 'nudgeOffset', delta: 0.1 }).state;
  assert.equal(s.offset, 1.3); // playing() começa com 1
  const r = applyCommand(s, { type: 'nudgeOffset', delta: -5 });
  assert.equal(r.state.offset, -3.7);
  assert.deepEqual(r.toTv, { type: 'offset', offset: -3.7 });
  assert.equal(applyCommand(s, { type: 'nudgeOffset', delta: 'x' }).toTv, null);
});

test('cada legenda guarda o seu atraso; trocar de legenda traz o dela', () => {
  let s = playing(); // file:a.srt com +1
  assert.deepEqual(s.offsets, { 'file:a.srt': 1 });
  let r = applyCommand(s, { type: 'setSubtitle', subtitleId: 'emb:2' });
  assert.equal(r.state.offset, 0);
  assert.deepEqual(r.toTv, { type: 'subtitle', subtitleId: 'emb:2', offset: 0 });
  s = applyCommand(r.state, { type: 'nudgeOffset', delta: -4 }).state;
  assert.deepEqual(s.offsets, { 'file:a.srt': 1, 'emb:2': -4 });
  r = applyCommand(s, { type: 'setSubtitle', subtitleId: 'file:a.srt' });
  assert.deepEqual(r.toTv, { type: 'subtitle', subtitleId: 'file:a.srt', offset: 1 });
  r = applyCommand(r.state, { type: 'setSubtitle', subtitleId: null });
  assert.deepEqual(r.toTv, { type: 'subtitle', subtitleId: null, offset: 0 });
  r = applyCommand(r.state, { type: 'setSubtitle', subtitleId: 'emb:2' });
  assert.equal(r.state.offset, -4);
});

test('zerar apaga o atraso gravado da legenda; sem legenda não há atraso', () => {
  let s = applyCommand(playing(), { type: 'setOffset', offset: 0 }).state;
  assert.deepEqual(s.offsets, {});
  s = applyCommand(s, { type: 'setSubtitle', subtitleId: null }).state;
  s = applyCommand(s, { type: 'setOffset', offset: 3 }).state;
  assert.equal(s.offset, 0);
  assert.deepEqual(s.offsets, {});
});

test('play recebe os atrasos gravados, só os válidos', () => {
  const { state } = applyCommand(initialState(), { ...PLAY, offsets: { 'emb:2': -4, ruim: 'x', zero: 0 } });
  assert.deepEqual(state.offsets, { 'emb:2': -4, 'file:a.srt': 1 });
});

test('atraso por toques não passa de ±600 s', () => {
  let s = playing();
  for (let i = 0; i < 5; i++) s = applyCommand(s, { type: 'nudgeOffset', delta: 200 }).state;
  assert.equal(s.offset, 600);
  assert.equal(s.offsets['file:a.srt'], 600);
});

test('no máximo 50 legendas com atraso gravado', () => {
  const offsets = {};
  for (let i = 0; i < 50; i++) offsets['file:' + i + '.srt'] = 1;
  let s = applyCommand(initialState(), { ...PLAY, subtitleId: 'file:0.srt', offsets }).state;
  s = applyCommand(s, { type: 'setSubtitle', subtitleId: 'file:nova.srt' }).state;
  s = applyCommand(s, { type: 'setOffset', offset: 2 }).state;
  assert.equal(s.offset, 2);
  assert.equal(Object.keys(s.offsets).length, 50);
  assert.equal(s.offsets['file:nova.srt'], undefined);
});
