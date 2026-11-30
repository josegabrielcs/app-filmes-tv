import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { listSidecarSubtitles, rankSubtitles } from '../src/server/subtitles/sidecar.js';

async function folder(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'side-'));
  for (const f of files) await fs.writeFile(path.join(dir, f), 'x');
  return dir;
}

async function suggestedFor(files, video) {
  const dir = await folder(files);
  const v = path.join(dir, video);
  const ranked = rankSubtitles(v, await listSidecarSubtitles(v));
  return { ranked, suggested: ranked.filter(o => o.suggested).map(o => o.label) };
}

test('acha legendas com qualquer nome na pasta', async () => {
  const dir = await folder(['Filme.mkv', 'legenda qualquer.SRT', 'nota.txt', 'sub.vtt', 'x.ass', 'y.ssa']);
  const opts = await listSidecarSubtitles(path.join(dir, 'Filme.mkv'));
  assert.deepEqual(opts.map(o => o.label).sort(), ['legenda qualquer.SRT', 'sub.vtt', 'x.ass', 'y.ssa']);
  const o = opts.find(x => x.label === 'legenda qualquer.SRT');
  assert.deepEqual(o, {
    id: 'file:legenda qualquer.SRT', label: 'legenda qualquer.SRT', kind: 'file',
    path: path.join(dir, 'legenda qualquer.SRT'), suggested: false,
  });
});

test('pasta sumida devolve lista vazia', async () => {
  assert.deepEqual(await listSidecarSubtitles('/nao/existe/Filme.mkv'), []);
});

test('única legenda da pasta é sugerida', async () => {
  const { suggested } = await suggestedFor(['Filme.mkv', 'zzz.srt'], 'Filme.mkv');
  assert.deepEqual(suggested, ['zzz.srt']);
});

test('pasta com vários filmes sugere a do filme certo', async () => {
  const files = ['Matrix.1999.mkv', 'Alien.1979.mkv', 'Matrix.1999.pt-BR.srt', 'Alien.1979.srt'];
  assert.deepEqual((await suggestedFor(files, 'Matrix.1999.mkv')).suggested, ['Matrix.1999.pt-BR.srt']);
  const alien = await suggestedFor(files, 'Alien.1979.mkv');
  assert.deepEqual(alien.suggested, ['Alien.1979.srt']);
  assert.equal(alien.ranked[0].label, 'Alien.1979.srt');
});

test('prefere português quando os nomes empatam', async () => {
  const { suggested } = await suggestedFor(['Filme.mkv', 'Filme.en.srt', 'Filme.pt-BR.srt'], 'Filme.mkv');
  assert.deepEqual(suggested, ['Filme.pt-BR.srt']);
});

test('nomes com acento e colchetes', async () => {
  const { suggested } = await suggestedFor(['Ação [2002].mkv', 'Acao 2002.srt', 'Outro.srt'], 'Ação [2002].mkv');
  assert.deepEqual(suggested, ['Acao 2002.srt']);
});

test('sem semelhança e várias legendas: nenhuma sugerida', async () => {
  const { suggested } = await suggestedFor(['Filme.mkv', 'aaa.srt', 'bbb.srt'], 'Filme.mkv');
  assert.deepEqual(suggested, []);
});

test('faixa embutida em português ganha de nada', () => {
  const ranked = rankSubtitles('/x/Filme.mkv', [
    { id: 'emb:2', label: 'English', kind: 'embedded', streamIndex: 2, language: 'eng', suggested: false },
    { id: 'emb:3', label: 'Português', kind: 'embedded', streamIndex: 3, language: 'por', suggested: false },
  ]);
  assert.equal(ranked[0].id, 'emb:3');
  assert.equal(ranked[0].suggested, true);
  assert.equal(ranked[1].suggested, false);
});
