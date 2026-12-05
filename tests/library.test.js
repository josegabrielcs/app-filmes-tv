import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { scanLibrary, movieId } from '../src/server/library.js';

async function tree(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lib-'));
  for (const f of files) {
    await fs.mkdir(path.dirname(path.join(dir, f)), { recursive: true });
    await fs.writeFile(path.join(dir, f), 'x');
  }
  return dir;
}

test('lista vídeos recursivamente, ignora não-vídeos e ocultos', async () => {
  const dir = await tree(['Cidade de Deus [2002] Ação.mkv', 'sub/Outro.MP4', 'leia.txt', '.oculto.mp4', 'Velho.avi']);
  const movies = await scanLibrary([dir]);
  assert.deepEqual(movies.map(m => m.title), ['Cidade de Deus', 'Outro']);
  assert.equal(movies[0].year, 2002);
  assert.equal(movies[0].file, 'Cidade de Deus [2002] Ação.mkv');
  assert.equal(movies[1].year, null);
  const outro = movies[1];
  assert.equal(outro.path, path.join(dir, 'sub', 'Outro.MP4'));
  assert.equal(outro.folder, dir);
  assert.equal(outro.id, movieId(outro.path));
});

test('pasta inexistente é ignorada sem erro', async () => {
  const dir = await tree(['A.mp4']);
  const movies = await scanLibrary([dir, path.join(dir, 'nao-existe')]);
  assert.deepEqual(movies.map(m => m.title), ['A']);
});

test('ordena em português', async () => {
  const dir = await tree(['b.mp4', 'Árvore.mp4', 'Zebra.mkv', 'abelha.webm']);
  const movies = await scanLibrary([dir]);
  assert.deepEqual(movies.map(m => m.title), ['abelha', 'Árvore', 'b', 'Zebra']);
});

test('movieId é estável e tem 12 hex', () => {
  const p = '/home/x/Filme.mkv';
  assert.match(movieId(p), /^[0-9a-f]{12}$/);
  assert.equal(movieId(p), movieId(p));
  assert.notEqual(movieId(p), movieId('/home/x/Outro.mkv'));
});

test('segue atalhos (symlinks) para filmes e pastas', async () => {
  const real = await tree(['Real.mp4', 'pasta/Dentro.mkv']);
  const dir = await tree([]);
  await fs.symlink(path.join(real, 'Real.mp4'), path.join(dir, 'Atalho.mp4'));
  await fs.symlink(path.join(real, 'pasta'), path.join(dir, 'pasta-atalho'));
  await fs.symlink(path.join(dir, 'nao-existe.mp4'), path.join(dir, 'Quebrado.mp4'));
  const movies = await scanLibrary([dir]);
  assert.deepEqual(movies.map(m => m.title), ['Atalho', 'Dentro']);
});
