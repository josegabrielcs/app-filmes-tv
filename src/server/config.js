import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Expande `~` no começo do caminho e devolve um caminho absoluto. */
export function expandHome(p) {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return path.resolve(p);
}

/**
 * Lê o config.json e aplica os padrões.
 * @returns {{ folders: string[], port: number, dataFile: string, dataDir: string, tmdbKey: string|null }}
 */
export function loadConfig(filePath) {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const dataFile = raw.dataFile
    ? expandHome(raw.dataFile)
    : path.join(os.homedir(), '.local', 'share', 'filmes-tv', 'progress.json');
  const tmdbKey = typeof raw.tmdbKey === 'string' && raw.tmdbKey.trim() ? raw.tmdbKey.trim() : null;
  return {
    folders: (raw.folders || []).map(expandHome),
    port: Number(raw.port) || 8080,
    dataFile,
    // Metadados e capas ficam ao lado do progress.json.
    dataDir: path.dirname(dataFile),
    tmdbKey,
  };
}
