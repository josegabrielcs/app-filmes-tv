import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setExtractDir, getCues } from '../src/server/subtitles/index.js';
import { createPrefetcher } from '../src/server/subtitles/prefetch.js';

let hasFfmpeg = true;
try { execFileSync('ffmpeg', ['-version']); execFileSync('ffprobe', ['-version']); } catch { hasFfmpeg = false; }
const skip = !hasFfmpeg && 'ffmpeg ausente';

let dir, cacheDir;

function makeMkv(name, withSub) {
  const v = path.join(dir, name);
  const args = ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=64x64:d=2'];
  if (withSub) args.push('-i', path.join(dir, 'fala.srt'), '-map', '0:v', '-map', '1:s', '-c:s', 'srt');
  args.push('-c:v', 'libx264', v);
  execFileSync('ffmpeg', args);
  return v;
}

/** Quantas extrações terminaram (pastas com pronto.json). */
async function doneCount() {
  let n = 0;
  for (const d of await fs.readdir(cacheDir)) {
    if ((await fs.readdir(path.join(cacheDir, d))).includes('pronto.json')) n++;
  }
  return n;
}

async function waitFor(cond, ms = 10000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await cond()) return true;
    await new Promise(r => setTimeout(r, 50));
  }
  return false;
}

test.before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'prefetch-'));
  cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'prefetch-cache-'));
  setExtractDir(cacheDir);
  if (hasFfmpeg) await fs.writeFile(path.join(dir, 'fala.srt'), '1\n00:00:00,500 --> 00:00:01,500\nOi\n');
});

test('com filme aberto na TV espera; sem filme, lê as legendas de um filme por vez', { skip }, async () => {
  const a = makeMkv('A.mkv', true);
  const b = makeMkv('B.mkv', true);
  const semLegenda = makeMkv('C.mkv', false);
  let playing = '/outro/filme.mp4';
  const prefetcher = createPrefetcher({ playingPath: () => playing });

  prefetcher.enqueue([a, semLegenda, b]);
  await new Promise(r => setTimeout(r, 300));
  assert.equal(await doneCount(), 0, 'não lê com filme aberto');

  playing = null;
  prefetcher.update();
  assert.ok(await waitFor(async () => (await doneCount()) === 2), 'as duas com legenda ficam prontas');
  assert.equal((await fs.readdir(cacheDir)).length, 2, 'o filme sem legenda não gera pasta');

  // Já pronta: a TV recebe a legenda inteira de primeira.
  const r = await getCues(b, 'emb:1');
  assert.equal(r.done, true);
  assert.equal(r.cues[0].text, 'Oi');
});
