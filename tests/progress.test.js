import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ProgressStore } from '../src/server/progress.js';

async function tmpFile() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'prog-'));
  return path.join(dir, 'sub', 'pasta', 'progress.json');
}

test('grava e relê do disco', async () => {
  const file = await tmpFile();
  const store = await ProgressStore.open(file);
  assert.equal(store.get('abc'), null);
  store.update('abc', { position: 600, duration: 6000, subtitleId: 'file:a.srt', offset: 0.5 });
  await store.flush();
  const again = await ProgressStore.open(file);
  const p = again.get('abc');
  assert.equal(p.position, 600);
  assert.equal(p.duration, 6000);
  assert.equal(p.subtitleId, 'file:a.srt');
  assert.equal(p.offset, 0.5);
  assert.equal(typeof p.updatedAt, 'number');
  assert.deepEqual(Object.keys(again.all()), ['abc']);
});

test('95% conta como assistido', async () => {
  const store = await ProgressStore.open(await tmpFile());
  store.update('abc', { position: 600, duration: 6000, subtitleId: 'file:a.srt', offset: -1 });
  store.update('abc', { position: 5700, duration: 6000, subtitleId: 'file:a.srt', offset: -1 });
  assert.equal(store.get('abc').position, 0);
  assert.equal(store.get('abc').subtitleId, 'file:a.srt');
  assert.equal(store.get('abc').offset, -1);
});

test('json corrompido vira vazio', async () => {
  const file = await tmpFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, '{');
  const store = await ProgressStore.open(file);
  assert.deepEqual(store.all(), {});
});

test('posição < 10s não sobrescreve, mas grava legenda e atraso', async () => {
  const store = await ProgressStore.open(await tmpFile());
  store.update('abc', { position: 5, duration: 6000, subtitleId: 'emb:2', offset: 1.5 });
  assert.equal(store.get('abc').position, 0);
  assert.equal(store.get('abc').subtitleId, 'emb:2');
  store.update('abc', { position: 300, duration: 6000, subtitleId: 'emb:2', offset: 1.5 });
  store.update('abc', { position: 3, duration: 6000, subtitleId: null, offset: 0 });
  assert.equal(store.get('abc').position, 300);
  assert.equal(store.get('abc').subtitleId, null);
});

test('flush sem mudanças e gravações seguidas não quebram', async () => {
  const file = await tmpFile();
  const store = await ProgressStore.open(file);
  await store.flush();
  store.update('a', { position: 100, duration: 1000, subtitleId: null, offset: 0 });
  await Promise.all([store.flush(), store.flush(), store.flush()]);
  assert.equal((await ProgressStore.open(file)).get('a').position, 100);
});

test('atraso por legenda: grava e lê; progresso antigo vale para a legenda dele', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'prog-off-'));
  const store = await ProgressStore.open(path.join(dir, 'p.json'));
  store.data.velho = { position: 0, duration: 0, subtitleId: 'file:a.srt', offset: -2, updatedAt: 0 };
  assert.deepEqual(store.offsetsOf('velho'), { 'file:a.srt': -2 });
  store.update('novo', { position: 0, duration: 0, subtitleId: 'emb:2', offset: -4, offsets: { 'emb:2': -4, 'file:b.srt': 7 } });
  assert.deepEqual(store.offsetsOf('novo'), { 'emb:2': -4, 'file:b.srt': 7 });
  assert.deepEqual(store.offsetsOf('nada'), {});
  // Já no formato novo, mesmo vazio: o atraso antigo não volta.
  store.data.zerado = { position: 0, duration: 0, subtitleId: 'file:a.srt', offset: -2, offsets: {}, updatedAt: 0 };
  assert.deepEqual(store.offsetsOf('zerado'), {});
});
