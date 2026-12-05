import fs from 'node:fs/promises';
import path from 'node:path';

/** @typedef {{ id: string, label: string, kind: 'file'|'embedded', path?: string, streamIndex?: number, language?: string, suggested: boolean, sparse?: boolean }} SubtitleOption */

export const SUBTITLE_EXTENSIONS = new Set(['.srt', '.vtt', '.ass', '.ssa']);
// Subpastas de legendas que vêm com os filmes (ex.: "Subs/" dos lançamentos do YTS).
// Só essas: a pasta do vídeo pode ser uma pasta grande com outros filmes em subpastas.
export const SUBTITLE_DIR = /^(subs?|subtitles?|legendas?)$/i;
// Uma legenda completa tem centenas de falas; com menos que isso é forçada (só as falas em
// outra língua) ou incompleta, e não deve ser sugerida.
export const SPARSE_BELOW = 100;
const MAX_COUNT_BYTES = 5 * 1024 * 1024;
const PT_TOKENS = new Set(['pt', 'ptbr', 'br', 'por', 'portugues', 'portuguese']);
const PT_LANGS = new Set(['por', 'pt', 'pt-br']);

function isSubtitleFile(entry) {
  return entry.isFile() && SUBTITLE_EXTENSIONS.has(path.extname(entry.name).toLowerCase());
}

/**
 * Caminho no disco de uma legenda pelo nome do id ("x.srt" ou "Subs/x.srt"), ou null se o nome
 * não for de uma legenda da pasta do vídeo ou de uma subpasta de legendas.
 */
export function sidecarPath(videoPath, name) {
  const parts = String(name).split('/');
  if (parts.length > 2 || parts.some(p => !p || p === '.' || p === '..' || p.includes('\\'))) return null;
  if (parts.length === 2 && !SUBTITLE_DIR.test(parts[0])) return null;
  if (!SUBTITLE_EXTENSIONS.has(path.extname(parts[parts.length - 1]).toLowerCase())) return null;
  return path.join(path.dirname(videoPath), ...parts);
}

async function readDir(dir) {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** Quantas falas o arquivo tem; null se não der para saber. */
async function countCues(file) {
  try {
    const stat = await fs.stat(file);
    if (stat.size > MAX_COUNT_BYTES) return null;
    const text = (await fs.readFile(file)).toString('latin1');
    const n = (text.match(/-->|^\s*Dialogue\s*:/gim) || []).length;
    return n || null;
  } catch {
    return null;
  }
}

/** Todas as legendas da pasta do vídeo e das subpastas de legendas, com qualquer nome. */
export async function listSidecarSubtitles(videoPath) {
  const dir = path.dirname(videoPath);
  const entries = await readDir(dir);
  const names = entries.filter(isSubtitleFile).map(e => e.name);
  for (const sub of entries.filter(e => e.isDirectory() && SUBTITLE_DIR.test(e.name))) {
    for (const e of await readDir(path.join(dir, sub.name))) {
      if (isSubtitleFile(e)) names.push(sub.name + '/' + e.name);
    }
  }
  return Promise.all(names.map(async name => {
    const file = path.join(dir, ...name.split('/'));
    const option = { id: 'file:' + name, label: name, kind: 'file', path: file, suggested: false };
    const count = await countCues(file);
    if (count !== null && count < SPARSE_BELOW) {
      option.sparse = true;
      option.label = name + ' (poucas falas)';
    }
    return option;
  }));
}

/** Minúsculas, sem pasta e extensão, sem acentos, pontuação vira espaço. */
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
  const ns = norm(option.id.slice(5));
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
 * As legendas com poucas falas vão para o fim e só são sugeridas se forem o único arquivo.
 * @param {string} videoPath
 * @param {SubtitleOption[]} options
 * @returns {SubtitleOption[]}
 */
export function rankSubtitles(videoPath, options) {
  const scored = options.map((o, i) => ({ o, i, s: score(videoPath, o), sparse: o.sparse ? 1 : 0 }));
  scored.sort((a, b) => a.sparse - b.sparse || b.s - a.s || a.i - b.i);
  const ranked = scored.map(x => ({ ...x.o, suggested: false }));
  const files = ranked.filter(o => o.kind === 'file');
  if (scored.length && !scored[0].sparse && scored[0].s >= 0.2) ranked[0].suggested = true;
  else if (files.length === 1) files[0].suggested = true;
  return ranked;
}
