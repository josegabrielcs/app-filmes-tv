import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { SPARSE_BELOW } from './sidecar.js';

/** @typedef {import('./sidecar.js').SubtitleOption} SubtitleOption */

// Só legendas de texto; as de imagem (PGS/VobSub) ficam de fora.
export const TEXT_CODECS = new Set(['subrip', 'ass', 'ssa', 'mov_text', 'webvtt']);

// Nome em português e outros nomes da língua (um título igual a um deles não acrescenta nada).
const LANGS = {
  por: ['Português', 'portuguese', 'portugues'], pt: 'por', 'pt-br': 'por', pob: 'por',
  spa: ['Espanhol', 'spanish', 'espanol', 'castellano'], es: 'spa',
  eng: ['Inglês', 'english', 'ingles'], en: 'eng',
  fre: ['Francês', 'french', 'francais', 'frances'], fra: 'fre', fr: 'fre',
  ita: ['Italiano', 'italian'], it: 'ita',
  ger: ['Alemão', 'german', 'deutsch', 'alemao'], deu: 'ger', de: 'ger',
  jpn: ['Japonês', 'japanese'], ja: 'jpn',
  kor: ['Coreano', 'korean'], ko: 'kor',
  chi: ['Chinês', 'chinese'], zho: 'chi', zh: 'chi',
  rus: ['Russo', 'russian'], ru: 'rus',
  dut: ['Holandês', 'dutch', 'nederlands'], nld: 'dut', nl: 'dut',
  swe: ['Sueco', 'swedish', 'svenska'], sv: 'swe',
  dan: ['Dinamarquês', 'danish', 'dansk'], da: 'dan',
  nor: ['Norueguês', 'norwegian', 'norsk'], nob: 'nor', no: 'nor',
  fin: ['Finlandês', 'finnish', 'suomi'], fi: 'fin',
  pol: ['Polonês', 'polish', 'polski'], pl: 'pol',
  tur: ['Turco', 'turkish', 'turkce'], tr: 'tur',
  gre: ['Grego', 'greek'], ell: 'gre', el: 'gre',
  ara: ['Árabe', 'arabic'], ar: 'ara',
  heb: ['Hebraico', 'hebrew'], he: 'heb',
  hin: ['Hindi', 'hindi'], hi: 'hin',
};

function langNames(code) {
  let v = LANGS[String(code || '').toLowerCase()];
  if (typeof v === 'string') v = LANGS[v];
  return Array.isArray(v) ? v : null;
}

const plain = s => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z]/g, '');

/** "Espanhol"; "Inglês · English [SDH]"; o título sozinho se a língua for desconhecida. */
export function trackLabel(language, title, index) {
  const names = langNames(language);
  if (!names) return title || language || 'Faixa ' + index;
  if (!title || names.some(n => plain(n) === plain(title))) return names[0];
  return names[0] + ' · ' + title;
}

/** "02:33:38.791000000" → segundos; null se não der. */
function tagSeconds(v) {
  const m = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(String(v || '').trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

/** Valor de uma tag do mkvmerge, que às vezes vem com a língua no nome (NUMBER_OF_FRAMES-eng). */
function tag(tags, name) {
  for (const k of Object.keys(tags)) if (k === name || k.startsWith(name + '-')) return tags[k];
  return undefined;
}

const ffprobeBin = () => process.env.FFPROBE_PATH || 'ffprobe';

function run(bin, args) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { maxBuffer: 50 * 1024 * 1024, encoding: 'buffer', timeout: 60000 }, (err, stdout) => {
      if (err) reject(err); else resolve(stdout);
    });
  });
}

// O ffprobe só lê o cabeçalho, mas a TV pergunta pelas legendas várias vezes: guarda por arquivo.
const probeCache = new Map();

/** @returns {Promise<SubtitleOption[]>} */
export async function listEmbeddedSubtitles(videoPath) {
  let key = null;
  try {
    const st = await fs.stat(videoPath);
    key = videoPath + '\0' + st.size + '\0' + st.mtimeMs;
  } catch { /* o ffprobe decide */ }
  if (key && probeCache.has(key)) return probeCache.get(key);
  let out;
  try {
    out = await run(ffprobeBin(), ['-v', 'error', '-select_streams', 's',
      '-show_entries', 'stream=index,codec_name:stream_tags:stream_disposition=forced', '-of', 'json', videoPath]);
  } catch {
    return [];
  }
  let streams;
  try {
    streams = JSON.parse(out.toString('utf8')).streams || [];
  } catch {
    return [];
  }
  const text = streams.filter(s => TEXT_CODECS.has(s.codec_name));
  // Uma faixa que termina muito antes das outras é só de trechos (ex.: as falas em outra língua).
  const durations = text.map(s => tagSeconds(tag(s.tags || {}, 'DURATION')));
  const longest = Math.max(0, ...durations.filter(d => d !== null));
  const options = text.map((s, i) => {
    const tags = s.tags || {};
    const frames = Number(tag(tags, 'NUMBER_OF_FRAMES'));
    const sparse = (s.disposition && s.disposition.forced === 1)
      || (Number.isFinite(frames) && frames > 0 && frames < SPARSE_BELOW)
      || (durations[i] !== null && longest > 0 && durations[i] < longest / 2);
    const option = {
      id: 'emb:' + s.index,
      label: trackLabel(tags.language, tags.title, s.index) + (sparse ? ' (poucas falas)' : '') + ' (embutida)',
      kind: 'embedded',
      streamIndex: s.index,
      suggested: false,
    };
    if (tags.language) option.language = tags.language;
    if (sparse) option.sparse = true;
    if (Number.isFinite(frames) && frames > 0) option.frames = frames; // falas que o arquivo diz ter
    return option;
  });
  if (key) {
    probeCache.set(key, options);
    if (probeCache.size > 50) probeCache.delete(probeCache.keys().next().value);
  }
  return options;
}
