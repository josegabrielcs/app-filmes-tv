import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { listSidecarSubtitles, rankSubtitles, sidecarPath } from '../src/server/subtitles/sidecar.js';

/** files: nomes (conteúdo 'x') ou { nome: conteúdo }; nomes com '/' criam a subpasta. */
async function folder(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'side-'));
  const entries = Array.isArray(files) ? files.map(f => [f, 'x']) : Object.entries(files);
  for (const [f, content] of entries) {
    await fs.mkdir(path.dirname(path.join(dir, f)), { recursive: true });
    await fs.writeFile(path.join(dir, f), content);
  }
  return dir;
}

function srt(n) {
  let out = '';
  for (let i = 0; i < n; i++) out += `${i + 1}\n00:00:${String(i % 60).padStart(2, '0')},000 --> 00:00:59,000\nfala\n\n`;
  return out;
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

test('acha legendas na subpasta Subs, mas não em outras subpastas', async () => {
  const dir = await folder(['Filme.mp4', 'Filme.srt', 'Subs/English.srt', 'Subs/nota.txt', 'legendas/pt.srt', 'Outro Filme/Outro.srt']);
  const opts = await listSidecarSubtitles(path.join(dir, 'Filme.mp4'));
  assert.deepEqual(opts.map(o => o.id).sort(), ['file:Filme.srt', 'file:Subs/English.srt', 'file:legendas/pt.srt']);
  const en = opts.find(o => o.id === 'file:Subs/English.srt');
  assert.equal(en.label, 'Subs/English.srt');
  assert.equal(en.path, path.join(dir, 'Subs', 'English.srt'));
});

test('sidecarPath só aceita a pasta do vídeo e subpastas de legendas', () => {
  const v = '/f/Filme.mp4';
  assert.equal(sidecarPath(v, 'a.srt'), '/f/a.srt');
  assert.equal(sidecarPath(v, 'Subs/a.srt'), '/f/Subs/a.srt');
  for (const bad of ['../a.srt', 'Subs/../a.srt', 'Outra/a.srt', 'Subs/x/a.srt', 'a.txt', 'Subs/a.mp4', '/a.srt', 'Subs/', '..\\a.srt', '']) {
    assert.equal(sidecarPath(v, bad), null, bad);
  }
});

test('legenda forçada com o nome do filme não é sugerida; a completa em português é', async () => {
  const video = 'The.Movie.2026.1080p.WEBRip.mp4';
  const { ranked, suggested } = await suggestedFor({
    [video]: 'v',
    'The.Movie.2026.1080p.WEBRip.srt': srt(31),
    'Subs/English.srt': srt(900),
    'Subs/European.por.srt': srt(800),
  }, video);
  assert.deepEqual(suggested, ['Subs/European.por.srt']);
  const forced = ranked[ranked.length - 1];
  assert.equal(forced.id, 'file:The.Movie.2026.1080p.WEBRip.srt');
  assert.equal(forced.sparse, true);
  assert.equal(forced.label, 'The.Movie.2026.1080p.WEBRip.srt (poucas falas)');
});

test('legenda com poucas falas ainda é sugerida se for o único arquivo', async () => {
  const { suggested } = await suggestedFor({ 'Filme.mkv': 'v', 'Filme.srt': srt(3) }, 'Filme.mkv');
  assert.deepEqual(suggested, ['Filme.srt (poucas falas)']);
});
