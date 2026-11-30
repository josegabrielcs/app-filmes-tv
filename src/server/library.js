import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/** @typedef {{ id: string, title: string, path: string, folder: string }} Movie */

// Sem .avi: o XviD não toca no navegador da TV (docs/spike-results.md).
export const VIDEO_EXTENSIONS = new Set(['.mp4', '.mkv', '.m4v', '.webm', '.mov']);

export function movieId(absPath) {
  return crypto.createHash('sha1').update(absPath).digest('hex').slice(0, 12);
}

async function walk(dir, folder, out) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return; // pasta ausente, pendrive removido ou sem permissão
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(full, folder, out);
    } else if (entry.isFile() && VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      out.push({ id: movieId(full), title: path.basename(entry.name, path.extname(entry.name)), path: full, folder });
    }
  }
}

/** @returns {Promise<Movie[]>} */
export async function scanLibrary(folders) {
  const out = [];
  for (const folder of folders) await walk(path.resolve(folder), path.resolve(folder), out);
  return out.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
}
