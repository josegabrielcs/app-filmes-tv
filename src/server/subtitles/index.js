import fs from 'node:fs/promises';
import path from 'node:path';
import { decodeSubtitleBuffer } from './decode.js';
import { parseSubtitle } from './parse.js';
import { listSidecarSubtitles, rankSubtitles, sidecarPath } from './sidecar.js';
import { listEmbeddedSubtitles } from './embedded.js';
import { ensureExtraction, readExtracted, waitExtraction } from './extract.js';

export { setExtractDir } from './extract.js';

/** @typedef {import('./parse.js').Cue} Cue */

const CACHE_SIZE = 20;
const cache = new Map();

/** @param {{ prefetch?: boolean }} [options] prefetch: false com outro filme aberto na TV */
export async function listSubtitles(videoPath, { prefetch = true } = {}) {
  const [sidecar, embedded] = await Promise.all([listSidecarSubtitles(videoPath), listEmbeddedSubtitles(videoPath)]);
  // Quem lista as legendas está para assistir: as embutidas já começam a sair do arquivo.
  if (prefetch && embedded.length) ensureExtraction(videoPath, embedded.map(o => o.streamIndex), false).catch(() => {});
  return rankSubtitles(videoPath, [...sidecar, ...embedded]);
}

function notFound() {
  return new Error('SUBTITLE_NOT_FOUND');
}

async function readSidecar(videoPath, subtitleId) {
  const name = subtitleId.slice(5);
  const file = sidecarPath(videoPath, name);
  if (!file) throw notFound();
  let buf;
  try {
    buf = await fs.readFile(file);
  } catch {
    throw notFound();
  }
  return parseSubtitle(decodeSubtitleBuffer(buf), path.extname(name).toLowerCase().slice(1));
}

/** Índices das faixas embutidas de texto, ou erro se `subtitleId` não for uma delas. */
async function embeddedIndexes(videoPath, subtitleId) {
  const index = Number(subtitleId.slice(4));
  if (!Number.isInteger(index) || index < 0) throw notFound();
  const indexes = (await listEmbeddedSubtitles(videoPath)).map(o => o.streamIndex);
  if (!indexes.includes(index)) throw notFound();
  return { index, indexes };
}

function remember(key, cues) {
  cache.set(key, cues);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
}

function cached(key) {
  if (!cache.has(key)) return null;
  const cues = cache.get(key);
  cache.delete(key);
  cache.set(key, cues); // mais recente no fim
  return cues;
}

async function cacheKey(videoPath, subtitleId) {
  // O mtime entra na chave: um .srt trocado no disco (mesmo nome) é relido.
  let mtime = 0;
  try {
    const source = subtitleId.startsWith('file:') ? sidecarPath(videoPath, subtitleId.slice(5)) : videoPath;
    if (source) mtime = (await fs.stat(source)).mtimeMs;
  } catch { /* quem lê decide se existe */ }
  return videoPath + '\0' + subtitleId + '\0' + mtime;
}

/**
 * As falas da legenda até onde já dá para ler. As da pasta saem inteiras na hora; as embutidas
 * podem vir pela metade (`done: false`), com `upTo` dizendo até que segundo do filme já foram lidas.
 * @returns {Promise<{ cues: Cue[], done: boolean, upTo: number }>}
 */
export async function getCues(videoPath, subtitleId) {
  const isFile = subtitleId.startsWith('file:');
  if (!isFile && !subtitleId.startsWith('emb:')) throw notFound();
  const key = await cacheKey(videoPath, subtitleId);
  const hit = cached(key);
  if (hit) return { cues: hit, done: true, upTo: Infinity };
  if (isFile) {
    const cues = await readSidecar(videoPath, subtitleId);
    remember(key, cues);
    return { cues, done: true, upTo: Infinity };
  }
  const { index, indexes } = await embeddedIndexes(videoPath, subtitleId);
  const { text, done, upTo } = await readExtracted(videoPath, index, indexes);
  let cues = parseSubtitle(decodeSubtitleBuffer(text), 'srt');
  if (done) remember(key, cues);
  // A última fala de um arquivo ainda sendo escrito pode estar cortada: volta na próxima leitura.
  else cues = cues.slice(0, -1);
  return { cues, done, upTo };
}

/** Todas as falas da legenda (espera a extração da faixa embutida terminar). @returns {Promise<Cue[]>} */
export async function loadCues(videoPath, subtitleId) {
  if (subtitleId.startsWith('emb:')) {
    const { indexes } = await embeddedIndexes(videoPath, subtitleId);
    await waitExtraction(videoPath, indexes);
  }
  const result = await getCues(videoPath, subtitleId);
  if (!result.done) throw new Error('EXTRACTION_FAILED');
  return result.cues;
}
