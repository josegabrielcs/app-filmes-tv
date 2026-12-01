import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { listEmbeddedSubtitles } from '../src/server/subtitles/embedded.js';
import { listSubtitles, loadCues } from '../src/server/subtitles/index.js';

let hasFfmpeg = true;
try { execFileSync('ffmpeg', ['-version']); execFileSync('ffprobe', ['-version']); } catch { hasFfmpeg = false; }

let dir, video;

test.before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'emb-'));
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
  assert.match(opts[0].label, /\(embutida\)$/);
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
