import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { probeDuration } from '../src/server/media-info.js';

let hasFfmpeg = true;
try { execFileSync('ffmpeg', ['-version']); execFileSync('ffprobe', ['-version']); } catch { hasFfmpeg = false; }

async function fakeProbe(script) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'probe-'));
  const bin = path.join(dir, 'ffprobe');
  await fs.writeFile(bin, '#!/bin/sh\n' + script + '\n', { mode: 0o755 });
  return bin;
}

async function withProbe(bin, fn) {
  const old = process.env.FFPROBE_PATH;
  process.env.FFPROBE_PATH = bin;
  try { return await fn(); } finally {
    if (old === undefined) delete process.env.FFPROBE_PATH; else process.env.FFPROBE_PATH = old;
  }
}

test('lê a duração e arredonda', { skip: process.platform === 'win32' && 'script sh' }, async () => {
  const bin = await fakeProbe('echo 5940.32');
  assert.equal(await withProbe(bin, () => probeDuration('/qualquer.mp4')), 5940);
});

test('ffprobe falhando devolve null', { skip: process.platform === 'win32' && 'script sh' }, async () => {
  const bin = await fakeProbe('exit 1');
  assert.equal(await withProbe(bin, () => probeDuration('/qualquer.mp4')), null);
});

test('saída que não é número devolve null', { skip: process.platform === 'win32' && 'script sh' }, async () => {
  const bin = await fakeProbe('echo N/A');
  assert.equal(await withProbe(bin, () => probeDuration('/qualquer.mp4')), null);
});

test('binário inexistente devolve null', async () => {
  assert.equal(await withProbe('/nao/existe/ffprobe', () => probeDuration('/qualquer.mp4')), null);
});

test('vídeo de verdade', { skip: !hasFfmpeg && 'ffmpeg ausente' }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'probe-'));
  const video = path.join(dir, 'Filme [2002].mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=64x64:d=3', '-c:v', 'libx264', video]);
  assert.equal(await probeDuration(video), 3);
});
