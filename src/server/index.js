import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import qrcode from 'qrcode-terminal';
import { loadConfig } from './config.js';
import { ProgressStore } from './progress.js';
import { createApp } from './app.js';
import { MetadataStore, PosterService } from './posters.js';
import { setExtractDir } from './subtitles/index.js';
import { prepareLegacy } from './legacy.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const configFile = process.argv[2] ?? 'config.json';

let config;
try {
  config = loadConfig(configFile);
} catch (err) {
  console.error(`Não consegui ler ${configFile}: ${err.message}`);
  console.error('Copie config.example.json para config.json e ajuste as pastas.');
  process.exit(1);
}

setExtractDir(path.join(config.dataDir, 'legendas'));
const progress = await ProgressStore.open(config.dataFile);
const metadata = await MetadataStore.open(path.join(config.dataDir, 'metadata.json'));
const posters = new PosterService({ store: metadata, postersDir: path.join(config.dataDir, 'posters'), tmdbKey: config.tmdbKey });
const webRoot = path.join(here, '..', 'web');
// Página da TV convertida para navegadores antigos (Chrome 49); só gera de novo se o código mudou.
const legacy = await prepareLegacy({ webRoot, cacheDir: path.join(config.dataDir, 'legacy') });
const { server } = await createApp({ folders: config.folders, progress, webRoot, posters, legacy });

server.on('error', err => {
  console.error(err.code === 'EADDRINUSE' ? `A porta ${config.port} já está em uso.` : err.message);
  process.exit(1);
});

server.listen(config.port, () => {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) ips.push(a.address);
  console.log('Pastas:', config.folders.join(', '));
  console.log(config.tmdbKey ? 'Capas: TMDB ligado.' : 'Capas: sem chave do TMDB (tmdbKey), usando capas desenhadas.');
  if (!legacy) console.log('TVs antigas: sem a versão convertida (veja o erro acima).');
  if (!ips.length) ips.push('localhost');
  for (const ip of ips) {
    console.log(`TV:      http://${ip}:${config.port}/tv`);
    console.log(`Celular: http://${ip}:${config.port}/`);
  }
  qrcode.generate(`http://${ips[0]}:${config.port}/`, { small: true });
});

async function shutdown() {
  await progress.flush().catch(() => {});
  await metadata.flush().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
