import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { cleanName } from './names.js';

/** @typedef {{ id: string, title: string, year: number|null, file: string, path: string, folder: string }} Movie */

// Sem .avi: o XviD não toca no navegador da TV (docs/spike-results.md).
export const VIDEO_EXTENSIONS = new Set(['.mp4', '.mkv', '.m4v', '.webm', '.mov']);

export function movieId(absPath) {
  return crypto.createHash('sha1').update(absPath).digest('hex').slice(0, 12);
}

async function walk(dir, folder, out, seen) {
  let entries;
  try {
    // Atalho que aponta para uma pasta acima (loop): pela pasta real, só passa uma vez.
    const real = await fs.realpath(dir);
    if (seen.has('real:' + real)) return;
    seen.add('real:' + real);
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return; // pasta ausente, pendrive removido ou sem permissão
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      try {
        const st = await fs.stat(full);
        isDir = st.isDirectory();
        isFile = st.isFile();
      } catch {
        continue; // atalho quebrado
      }
    }
    if (isDir) {
      await walk(full, folder, out, seen);
    } else if (isFile && VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      const { title, year } = cleanName(entry.name);
      out.push({ id: movieId(full), title, year, file: entry.name, path: full, folder });
    }
  }
}

/** @returns {Promise<Movie[]>} */
export async function scanLibrary(folders) {
  const out = [];
  const seen = new Set();
  for (const folder of folders) await walk(path.resolve(folder), path.resolve(folder), out, seen);
  return out.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
}
