import fs from 'node:fs/promises';
import path from 'node:path';

/** @typedef {{ id: string, label: string, kind: 'file'|'embedded', path?: string, streamIndex?: number, language?: string, suggested: boolean }} SubtitleOption */

export const SUBTITLE_EXTENSIONS = new Set(['.srt', '.vtt', '.ass', '.ssa']);
const PT_TOKENS = new Set(['pt', 'ptbr', 'br', 'por', 'portugues', 'portuguese']);
const PT_LANGS = new Set(['por', 'pt', 'pt-br']);

/** Todas as legendas da mesma pasta do vídeo, com qualquer nome. */
export async function listSidecarSubtitles(videoPath) {
  const dir = path.dirname(videoPath);
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter(e => e.isFile() && SUBTITLE_EXTENSIONS.has(path.extname(e.name).toLowerCase()))
    .map(e => ({ id: 'file:' + e.name, label: e.name, kind: 'file', path: path.join(dir, e.name), suggested: false }));
}

/** Minúsculas, sem extensão, sem acentos, pontuação vira espaço. */
function norm(fileName) {
  const base = path.basename(fileName, path.extname(fileName));
  return base.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[._\-[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
}

function tokens(s) {
  return new Set(s.split(' ').filter(Boolean));
}

function score(videoPath, option) {
  if (option.kind === 'embedded') return PT_LANGS.has(String(option.language || '').toLowerCase()) ? 0.3 : 0;
  const nv = norm(videoPath);
  const ns = norm(option.label);
  const tv = tokens(nv);
  const ts = tokens(ns);
  let inter = 0;
  for (const t of ts) if (tv.has(t)) inter++;
  const union = new Set([...tv, ...ts]).size;
  let s = union ? inter / union : 0;
  if (nv && ns.startsWith(nv)) s += 0.5;
  if ([...ts].some(t => PT_TOKENS.has(t))) s += 0.2;
  return s;
}

/**
 * Ordena as opções da mais provável para a menos provável e marca no máximo uma como sugerida.
 * @param {string} videoPath
 * @param {SubtitleOption[]} options
 * @returns {SubtitleOption[]}
 */
export function rankSubtitles(videoPath, options) {
  const scored = options.map((o, i) => ({ o, i, s: score(videoPath, o) }));
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  const ranked = scored.map(x => ({ ...x.o, suggested: false }));
  const files = ranked.filter(o => o.kind === 'file');
  if (scored.length && scored[0].s > 0.2) ranked[0].suggested = true;
  else if (files.length === 1) files[0].suggested = true;
  return ranked;
}
