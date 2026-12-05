import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/server/config.js';

async function writeConfig(obj) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cfg-'));
  const file = path.join(dir, 'config.json');
  await fs.writeFile(file, JSON.stringify(obj));
  return file;
}

test('aplica padrões e expande ~', async () => {
  const cfg = loadConfig(await writeConfig({ folders: ['~/Filmes', '/media/x'] }));
  assert.equal(cfg.folders[0], path.join(os.homedir(), 'Filmes'));
  assert.equal(cfg.folders[1], path.resolve('/media/x'));
  assert.equal(cfg.port, 8080);
  assert.equal(cfg.dataFile, path.join(os.homedir(), '.local', 'share', 'filmes-tv', 'progress.json'));
});

test('respeita porta e dataFile informados', async () => {
  const cfg = loadConfig(await writeConfig({ folders: [], port: 9000, dataFile: '~/p.json' }));
  assert.equal(cfg.port, 9000);
  assert.equal(cfg.dataFile, path.join(os.homedir(), 'p.json'));
});

test('tmdbKey e dataDir', async () => {
  const sem = loadConfig(await writeConfig({ folders: [] }));
  assert.equal(sem.tmdbKey, null);
  assert.equal(sem.dataDir, path.join(os.homedir(), '.local', 'share', 'filmes-tv'));
  assert.equal(loadConfig(await writeConfig({ folders: [], tmdbKey: '  ' })).tmdbKey, null);
  const com = loadConfig(await writeConfig({ folders: [], tmdbKey: ' abc123 ', dataFile: '/tmp/x/p.json' }));
  assert.equal(com.tmdbKey, 'abc123');
  assert.equal(com.dataDir, path.resolve('/tmp/x'));
});
