import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { listEmbeddedSubtitles, trackLabel } from '../src/server/subtitles/embedded.js';
import { listSubtitles, loadCues, getCues, setExtractDir } from '../src/server/subtitles/index.js';

let hasFfmpeg = true;
try { execFileSync('ffmpeg', ['-version']); execFileSync('ffprobe', ['-version']); } catch { hasFfmpeg = false; }

let dir, video, cacheDir;

test.before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'emb-'));
  cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'emb-cache-'));
  setExtractDir(cacheDir);
  video = path.join(dir, 'Ação [2002].mkv');
  // Legenda .srt na pasta, em windows-1252.
  await fs.writeFile(path.join(dir, 'Acao 2002.srt'),
    Buffer.concat([Buffer.from('1\r\n00:00:01,000 --> 00:00:02,000\r\nN'), Buffer.from([0xe3]), Buffer.from('o '), Buffer.from([0xe9]), Buffer.from('\r\n')]));
  if (!hasFfmpeg) return;
  const srt = path.join(dir, 'emb.srt');
  await fs.writeFile(srt, '1\n00:00:00,500 --> 00:00:01,500\nOlá\n');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=64x64:d=3', '-i', srt,
    '-map', '0:v', '-map', '1:s', '-c:v', 'libx264', '-c:s', 'srt', '-metadata:s:s:0', 'language=por', video]);
  await fs.rm(srt);
});

test('lista faixa embutida de texto', { skip: !hasFfmpeg && 'ffmpeg ausente' }, async () => {
  const opts = await listEmbeddedSubtitles(video);
  assert.equal(opts.length, 1);
  assert.equal(opts[0].id, 'emb:1');
  assert.equal(opts[0].kind, 'embedded');
  assert.equal(opts[0].language, 'por');
  assert.equal(opts[0].streamIndex, 1);
  assert.equal(opts[0].label, 'Português (embutida)');
});

test('listSubtitles junta pasta e embutidas, com uma sugerida', { skip: !hasFfmpeg && 'ffmpeg ausente' }, async () => {
  const opts = await listSubtitles(video);
  assert.deepEqual(opts.map(o => o.id).sort(), ['emb:1', 'file:Acao 2002.srt']);
  assert.equal(opts.filter(o => o.suggested).length, 1);
  // O .srt da pasta tem uma fala só (poucas falas): a faixa embutida em português vem antes.
  assert.equal(opts[0].id, 'emb:1');
  assert.equal(opts[0].suggested, true);
  assert.equal(opts[1].sparse, true);
});

test('loadCues de faixa embutida', { skip: !hasFfmpeg && 'ffmpeg ausente' }, async () => {
  const cues = await loadCues(video, 'emb:1');
  assert.equal(cues[0].text, 'Olá');
  assert.equal(cues[0].start, 0.5);
});

test('loadCues de arquivo da pasta', async () => {
  const cues = await loadCues(video, 'file:Acao 2002.srt');
  assert.deepEqual(cues, [{ start: 1, end: 2, text: 'Não é' }]);
});

test('id inválido ou com ../ lança SUBTITLE_NOT_FOUND', async () => {
  for (const id of ['file:nao-existe.srt', 'file:../x.srt', 'file:sub/x.srt', 'file:..\\x.srt', 'emb:99', 'emb:abc', 'qualquer', 'file:Ação [2002].mkv']) {
    await assert.rejects(loadCues(video, id), { message: 'SUBTITLE_NOT_FOUND' }, id);
  }
});

test('sem ffprobe não quebra', async () => {
  const old = process.env.FFPROBE_PATH;
  process.env.FFPROBE_PATH = path.join(dir, 'nao-existe-ffprobe');
  const later = new Date(Date.now() + 10000); // outro mtime: não usa o resultado guardado
  await fs.utimes(video, later, later);
  try {
    assert.deepEqual(await listEmbeddedSubtitles(video), []);
  } finally {
    if (old === undefined) delete process.env.FFPROBE_PATH; else process.env.FFPROBE_PATH = old;
  }
});

test('legenda trocada no disco é relida', async () => {
  const file = path.join(dir, 'Acao 2002.srt');
  assert.equal((await loadCues(video, 'file:Acao 2002.srt'))[0].text, 'Não é');
  await fs.writeFile(file, '1\n00:00:01,000 --> 00:00:02,000\nNova\n');
  const later = new Date(Date.now() + 5000);
  await fs.utimes(file, later, later);
  assert.equal((await loadCues(video, 'file:Acao 2002.srt'))[0].text, 'Nova');
});

test('nome da faixa: língua em português, título só se acrescentar algo', () => {
  assert.equal(trackLabel('spa', undefined, 2), 'Espanhol');
  assert.equal(trackLabel('eng', 'English', 2), 'Inglês');
  assert.equal(trackLabel('eng', 'English [SDH]', 3), 'Inglês · English [SDH]');
  assert.equal(trackLabel('fre', 'Français', 4), 'Francês');
  assert.equal(trackLabel('pt', undefined, 4), 'Português');
  assert.equal(trackLabel('xyz', 'Klingon', 5), 'Klingon');
  assert.equal(trackLabel(undefined, undefined, 6), 'Faixa 6');
});

test('faixa que acaba muito antes das outras é de poucas falas e não é sugerida', { skip: !hasFfmpeg && 'ffmpeg ausente' }, async () => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'emb2-'));
  const curta = path.join(d, 'curta.srt');
  const longa = path.join(d, 'longa.srt');
  await fs.writeFile(curta, '1\n00:00:00,500 --> 00:00:01,000\nSó um trecho\n');
  await fs.writeFile(longa, '1\n00:00:00,500 --> 00:00:01,000\nUm\n\n2\n00:00:05,000 --> 00:00:05,500\nDois\n');
  const v = path.join(d, 'Filme.mkv');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=64x64:d=6', '-i', curta, '-i', longa,
    '-map', '0:v', '-map', '1:s', '-map', '2:s', '-c:v', 'libx264', '-c:s', 'srt',
    '-metadata:s:s:0', 'language=por', '-metadata:s:s:1', 'language=por', v]);
  await fs.rm(curta);
  await fs.rm(longa);
  const opts = await listSubtitles(v);
  assert.deepEqual(opts.map(o => o.label), ['Português (embutida)', 'Português (poucas falas) (embutida)']);
  assert.equal(opts[0].suggested, true);
  assert.equal(opts[1].sparse, true);
});

test('faixa embutida fica guardada em disco depois de extraída', { skip: !hasFfmpeg && 'ffmpeg ausente' }, async () => {
  await loadCues(video, 'emb:1');
  const dirs = await fs.readdir(cacheDir);
  const saved = await Promise.all(dirs.map(x => fs.readdir(path.join(cacheDir, x))));
  assert.ok(saved.some(files => files.includes('pronto.json') && files.includes('1.srt')));
  const r = await getCues(video, 'emb:1');
  assert.equal(r.done, true);
  assert.equal(r.cues[0].text, 'Olá');
});
