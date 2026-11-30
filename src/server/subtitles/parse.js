/** @typedef {{ start: number, end: number, text: string }} Cue */

// 00:01:02,500 · 01:02.500 · 1:02:03.5
const TIME = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[,.](\d{1,3}))?$/;

function parseTime(s) {
  const m = TIME.exec(s.trim());
  if (!m) return null;
  const [, h, min, sec, frac] = m;
  return Number(h || 0) * 3600 + Number(min) * 60 + Number(sec) + (frac ? Number(frac.padEnd(3, '0')) / 1000 : 0);
}

function cleanText(text) {
  return text
    .replace(/\{[^}]*\}/g, '')      // {\an8}, {\i1}
    .replace(/<[^>]+>/g, '')        // <i>, <font ...>
    .replace(/\\N|\\n/g, '\n')      // quebras do ASS
    .replace(/\\h/g, ' ')
    .split('\n').map(l => l.trim()).filter(Boolean).join('\n');
}

function byStart(a, b) {
  return a.start - b.start || a.end - b.end;
}

/** srt e vtt: blocos separados por linha em branco, com uma linha "início --> fim". */
function parseBlocks(text) {
  const cues = [];
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split('\n');
    const i = lines.findIndex(l => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const start = parseTime(a);
    const end = parseTime((b || '').trim().split(/\s+/)[0] || '');
    if (start === null || end === null || end < start) continue;
    const body = cleanText(lines.slice(i + 1).join('\n'));
    if (body) cues.push({ start, end, text: body });
  }
  return cues;
}

/** ass/ssa: linhas "Dialogue:" da seção [Events], guiadas pela linha "Format:". */
function parseAss(text) {
  const cues = [];
  let inEvents = false;
  let fields = null;
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (t.startsWith('[')) { inEvents = t.toLowerCase() === '[events]'; continue; }
    if (!inEvents) continue;
    if (/^format\s*:/i.test(t)) {
      fields = t.slice(t.indexOf(':') + 1).split(',').map(f => f.trim().toLowerCase());
      continue;
    }
    if (!fields || !/^dialogue\s*:/i.test(t)) continue;
    const textIdx = fields.indexOf('text');
    const startIdx = fields.indexOf('start');
    const endIdx = fields.indexOf('end');
    if (textIdx < 0 || startIdx < 0 || endIdx < 0) continue;
    const parts = t.slice(t.indexOf(':') + 1).split(',');
    if (parts.length < fields.length) continue;
    const start = parseTime(parts[startIdx]);
    const end = parseTime(parts[endIdx]);
    if (start === null || end === null || end < start) continue;
    const body = cleanText(parts.slice(textIdx).join(','));
    if (body) cues.push({ start, end, text: body });
  }
  return cues;
}

/**
 * @param {string} text
 * @param {'srt'|'vtt'|'ass'|'ssa'} format
 * @returns {Cue[]}
 */
export function parseSubtitle(text, format) {
  const cues = format === 'ass' || format === 'ssa' ? parseAss(text) : parseBlocks(text);
  return cues.sort(byStart);
}
