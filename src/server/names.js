import path from 'node:path';

// Marcadores de qualidade/origem que encerram o título quando o nome não tem ano.
const QUALITY = ['2160p', '1080p', '720p', '480p', '4k', 'bluray', 'brrip', 'bdrip', 'webrip', 'web-dl', 'webdl',
  'hdrip', 'dvdrip', 'hdtv', 'x264', 'x265', 'h264', 'h265', 'hevc', 'aac', 'ac3', 'dts', 'yts', 'yify'];
const QUALITY_RE = new RegExp(`(?:^|[\\s\\[(\\-])(?:${QUALITY.join('|')})(?=$|[\\s\\])\\-])`, 'i');
// Ano com 4 dígitos, sem ser parte de resolução (1920x1080).
const YEAR_RE = /(?<![\dx])(?:19|20)\d\d(?![\dx])/gi;

const tidy = s => s.replace(/\s+/g, ' ').replace(/[\s([\-]+$/, '').replace(/^[\s\-]+/, '').trim();

/**
 * Tira do nome do arquivo o título e o ano, descartando qualidade, grupo e extensão.
 * Ex.: "A.Fistful.Of.Dollars.1964.1080p.BluRay.x264-[YTS.AM].mp4" → { title: "A Fistful Of Dollars", year: 1964 }
 * @param {string} fileName nome do arquivo com extensão
 * @returns {{ title: string, year: number|null }}
 */
export function cleanName(fileName) {
  const base = path.basename(fileName, path.extname(fileName));
  const text = base.replace(/[._]/g, ' ');
  const maxYear = new Date().getFullYear() + 1;

  // O ano de lançamento é o último ano plausível: "Wonder Woman 1984 2020" → título com 1984, ano 2020.
  let found = null;
  for (const m of text.matchAll(YEAR_RE)) {
    const year = Number(m[0]);
    const before = tidy(text.slice(0, m.index));
    // Um ano no começo faz parte do título ("2001 A Space Odyssey", "1917").
    if (!before || year > maxYear) continue;
    found = { title: before, year };
  }
  if (found) return found;

  let end = text.length;
  const bracket = text.search(/[[(]/);
  if (bracket >= 0) end = bracket;
  const q = text.match(QUALITY_RE);
  if (q && q.index < end) end = q.index;
  const title = tidy(text.slice(0, end));
  return { title: title || base, year: null };
}

/**
 * Duração para mostrar embaixo da capa: 5940 → "1h39", 2880 → "48min".
 * @param {number|null} seconds
 */
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds / 60);
  if (total < 60) return `${total}min`;
  return `${Math.floor(total / 60)}h${String(total % 60).padStart(2, '0')}`;
}
