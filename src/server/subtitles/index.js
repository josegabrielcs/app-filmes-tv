import fs from 'node:fs/promises';
import path from 'node:path';
import { decodeSubtitleBuffer } from './decode.js';
import { parseSubtitle } from './parse.js';
import { listSidecarSubtitles, rankSubtitles, SUBTITLE_EXTENSIONS } from './sidecar.js';
import { listEmbeddedSubtitles, extractEmbeddedSubtitle } from './embedded.js';

/** @typedef {import('./parse.js').Cue} Cue */

const CACHE_SIZE = 20;
const cache = new Map();

export async function listSubtitles(videoPath) {
  const [sidecar, embedded] = await Promise.all([listSidecarSubtitles(videoPath), listEmbeddedSubtitles(videoPath)]);
  return rankSubtitles(videoPath, [...sidecar, ...embedded]);
}

function notFound() {
  return new Error('SUBTITLE_NOT_FOUND');
}

async function readCues(videoPath, subtitleId) {
  if (subtitleId.startsWith('file:')) {
    const name = subtitleId.slice(5);
    const ext = path.extname(name).toLowerCase();
    if (!name || name !== path.basename(name) || /[\\/]/.test(name) || name === '..' || !SUBTITLE_EXTENSIONS.has(ext)) throw notFound();
    let buf;
    try {
      buf = await fs.readFile(path.join(path.dirname(videoPath), name));
    } catch {
      throw notFound();
    }
    return parseSubtitle(decodeSubtitleBuffer(buf), ext.slice(1));
  }
  if (subtitleId.startsWith('emb:')) {
    const index = Number(subtitleId.slice(4));
    if (!Number.isInteger(index) || index < 0) throw notFound();
    const embedded = await listEmbeddedSubtitles(videoPath);
    if (!embedded.some(o => o.streamIndex === index)) throw notFound();
    return parseSubtitle(decodeSubtitleBuffer(Buffer.from(await extractEmbeddedSubtitle(videoPath, index))), 'srt');
  }
  throw notFound();
}

/** @returns {Promise<Cue[]>} */
export async function loadCues(videoPath, subtitleId) {
  // O mtime entra na chave: um .srt trocado no disco (mesmo nome) é relido.
  let mtime = 0;
  try {
    const source = subtitleId.startsWith('file:') && !/[\\/]/.test(subtitleId)
      ? path.join(path.dirname(videoPath), subtitleId.slice(5)) : videoPath;
    mtime = (await fs.stat(source)).mtimeMs;
  } catch { /* readCues decide se existe */ }
  const key = videoPath + '\0' + subtitleId + '\0' + mtime;
  if (cache.has(key)) {
    const cues = cache.get(key);
    cache.delete(key);
    cache.set(key, cues); // mais recente no fim
    return cues;
  }
  const cues = await readCues(videoPath, subtitleId);
  cache.set(key, cues);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
  return cues;
}
