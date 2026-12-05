import fs from 'node:fs/promises';
import zlib from 'node:zlib';

// Leitura rápida das legendas de um MKV. O índice do arquivo (Cues) costuma apontar a posição
// exata de cada fala; então, em vez de ler o arquivo inteiro (minutos num pendrive), o servidor
// pula direto para cada uma (segundos). Qualquer coisa fora do esperado devolve null, e quem chamou
// volta para o ffmpeg, que lê o arquivo inteiro.

/** @typedef {import('./parse.js').Cue} Cue */

const ID = {
  EBML: 0x1A45DFA3, Segment: 0x18538067, SeekHead: 0x114D9B74, Seek: 0x4DBB, SeekID: 0x53AB,
  SeekPosition: 0x53AC, Info: 0x1549A966, TimestampScale: 0x2AD7B1, Tracks: 0x1654AE6B,
  TrackEntry: 0xAE, TrackNumber: 0xD7, TrackType: 0x83, CodecID: 0x86, ContentEncodings: 0x6D80,
  ContentEncoding: 0x6240, ContentCompression: 0x5034, ContentCompAlgo: 0x4254,
  ContentCompSettings: 0x4255, ContentEncryption: 0x5035, Cues: 0x1C53BB6B, CuePoint: 0xBB,
  CueTime: 0xB3, CueTrackPositions: 0xB7, CueTrack: 0xF7, CueClusterPosition: 0xF1,
  CueRelativePosition: 0xF0, CueDuration: 0xB2, Cluster: 0x1F43B675, Timestamp: 0xE7,
  ContentEncodingScope: 0x5032, CRC32: 0xBF, Void: 0xEC,
  BlockGroup: 0xA0, Block: 0xA1, SimpleBlock: 0xA3, BlockDuration: 0x9B,
};
const TYPE_VIDEO = 1;
const TYPE_AUDIO = 2;
const TYPE_SUBTITLE = 0x11;
const TEXT_CODECS = new Set(['S_TEXT/UTF8', 'S_TEXT/ASCII', 'S_TEXT/ASS', 'S_TEXT/SSA', 'S_TEXT/WEBVTT', 'S_ASS', 'S_SSA']);
const MAX_MASTER = 32 * 1024 * 1024; // Tracks, Cues etc. maiores que isso: arquivo estranho
const PAGE = 8192;
const NO_END = 4; // fala sem duração: até a próxima, no máximo 4 s

class Fail extends Error {}
const fail = why => { throw new Fail(why); };

/** Número EBML de tamanho variável. Com `marker`, mantém o bit de tamanho (para os IDs). */
function vint(buf, off, marker) {
  const first = buf[off];
  if (first === undefined) fail('fim do buffer');
  let len = 1;
  let mask = 0x80;
  while (len <= 8 && !(first & mask)) { mask >>= 1; len++; }
  if (len > 8 || off + len > buf.length) fail('número EBML inválido');
  let value = marker ? first : first & (mask - 1);
  let allOnes = (first & (mask - 1)) === mask - 1;
  for (let i = 1; i < len; i++) {
    value = value * 256 + buf[off + i];
    if (buf[off + i] !== 0xff) allOnes = false;
  }
  return { value, len, unknown: !marker && allOnes };
}

/** Cabeçalho de um elemento: id, tamanho dos dados e onde os dados começam. */
function header(buf, off) {
  const id = vint(buf, off, true);
  const size = vint(buf, off + id.len, false);
  return { id: id.value, size: size.unknown ? null : size.value, data: off + id.len + size.len };
}

/** Os filhos de um elemento já lido em `buf`, de `start` a `end`. */
function* children(buf, start, end) {
  let off = start;
  while (off < end) {
    const h = header(buf, off);
    if (h.size === null || h.data + h.size > end) fail('elemento cortado');
    yield h;
    off = h.data + h.size;
  }
}

const uint = (buf, h) => {
  let v = 0;
  for (let i = 0; i < h.size; i++) v = v * 256 + buf[h.data + i];
  return v;
};
const str = (buf, h) => buf.toString('latin1', h.data, h.data + h.size).replace(/\0+$/, '');

class Reader {
  constructor(fh) {
    this.fh = fh;
    this.pageAt = -1;
    this.page = null;
  }

  async read(pos, len) {
    const buf = Buffer.alloc(len);
    const { bytesRead } = await this.fh.read(buf, 0, len, pos);
    return buf.subarray(0, bytesRead);
  }

  /** Lê pouco, guardando a última página: falas vizinhas costumam cair na mesma. */
  async small(pos, len) {
    const start = Math.floor(pos / PAGE) * PAGE;
    if (pos + len <= start + PAGE) {
      if (this.pageAt !== start) {
        this.page = await this.read(start, PAGE);
        this.pageAt = start;
      }
      return this.page.subarray(pos - start, pos - start + len);
    }
    return this.read(pos, len);
  }

  /** Um elemento inteiro (cabeçalho e dados) a partir de `pos`. */
  async element(pos, maxSize = MAX_MASTER) {
    let buf = await this.small(pos, 16);
    const h = header(buf, 0);
    if (h.size === null || h.size > maxSize) fail('elemento grande ou sem tamanho');
    if (h.data + h.size > buf.length) buf = await this.read(pos, h.data + h.size);
    if (h.data + h.size > buf.length) fail('arquivo cortado');
    return { buf, h };
  }
}

function parseTracks(buf, h) {
  const tracks = [];
  for (const e of children(buf, h.data, h.data + h.size)) {
    if (e.id !== ID.TrackEntry) continue;
    const t = { number: null, type: null, codec: '', strip: null, zlib: false };
    for (const c of children(buf, e.data, e.data + e.size)) {
      if (c.id === ID.TrackNumber) t.number = uint(buf, c);
      else if (c.id === ID.TrackType) t.type = uint(buf, c);
      else if (c.id === ID.CodecID) t.codec = str(buf, c);
      else if (c.id === ID.ContentEncodings) {
        const encs = [...children(buf, c.data, c.data + c.size)].filter(x => x.id === ID.ContentEncoding);
        if (encs.length > 1) t.unsupported = true;
        for (const enc of encs) {
          const kids = [...children(buf, enc.data, enc.data + enc.size)];
          const scope = kids.find(k => k.id === ID.ContentEncodingScope);
          if (scope && !(uint(buf, scope) & 1)) continue; // só vale para o CodecPrivate, não para as falas
          for (const k of kids) {
            if (k.id === ID.ContentEncryption) t.unsupported = true;
            if (k.id !== ID.ContentCompression) continue;
            let algo = 0; // zlib é o padrão
            let settings = null;
            for (const x of children(buf, k.data, k.data + k.size)) {
              if (x.id === ID.ContentCompAlgo) algo = uint(buf, x);
              if (x.id === ID.ContentCompSettings) settings = buf.subarray(x.data, x.data + x.size);
            }
            if (algo === 0) t.zlib = true;
            else if (algo === 3 && settings) t.strip = Buffer.from(settings);
            else t.unsupported = true;
          }
        }
      }
    }
    tracks.push(t);
  }
  return tracks;
}

function parseCues(buf, h, wanted) {
  /** @type {Map<number, { time: number, cluster: number, rel: number, duration: number|null }[]>} */
  const byTrack = new Map([...wanted].map(n => [n, []]));
  for (const p of children(buf, h.data, h.data + h.size)) {
    if (p.id !== ID.CuePoint) continue;
    let time = null;
    const positions = [];
    for (const c of children(buf, p.data, p.data + p.size)) {
      if (c.id === ID.CueTime) time = uint(buf, c);
      if (c.id !== ID.CueTrackPositions) continue;
      const tp = { track: null, cluster: null, rel: null, duration: null };
      for (const x of children(buf, c.data, c.data + c.size)) {
        if (x.id === ID.CueTrack) tp.track = uint(buf, x);
        else if (x.id === ID.CueClusterPosition) tp.cluster = uint(buf, x);
        else if (x.id === ID.CueRelativePosition) tp.rel = uint(buf, x);
        else if (x.id === ID.CueDuration) tp.duration = uint(buf, x);
      }
      positions.push(tp);
    }
    for (const tp of positions) {
      if (!byTrack.has(tp.track)) continue;
      // Sem a posição exata dentro do bloco, teria que ler o bloco inteiro: deixa para o ffmpeg.
      if (time === null || tp.cluster === null || tp.rel === null) fail('índice sem posição exata');
      byTrack.get(tp.track).push({ time, cluster: tp.cluster, rel: tp.rel, duration: tp.duration });
    }
  }
  for (const list of byTrack.values()) if (!list.length) fail('faixa fora do índice');
  return byTrack;
}

/** Texto da fala. No ASS do MKV o bloco é "ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text". */
function payloadText(track, payload) {
  let data = payload;
  if (track.strip) data = Buffer.concat([track.strip, data]);
  if (track.zlib) data = zlib.inflateSync(data);
  let text = data.toString('utf8');
  if (/ASS|SSA/.test(track.codec)) {
    const parts = text.split(',');
    if (parts.length >= 9) text = parts.slice(8).join(',');
  }
  return text.replace(/\r\n?/g, '\n').trim();
}

/**
 * As falas das faixas `streamIndexes` (os índices do ffprobe), lidas pelo índice do MKV.
 * @returns {Promise<Map<number, Cue[]>|null>} null: não deu para ler assim (use o ffmpeg)
 */
export async function readMkvSubtitles(videoPath, streamIndexes, expected = new Map()) {
  let fh;
  try {
    fh = await fs.open(videoPath, 'r');
    return await readWith(new Reader(fh), streamIndexes, expected);
  } catch (err) {
    if (process.env.MKV_DEBUG) console.error('mkv:', err.message);
    if (!(err instanceof Fail) && !(err instanceof RangeError)) console.error('Legendas: leitura rápida do MKV falhou:', err.message);
    return null;
  } finally {
    await fh?.close();
  }
}

async function readWith(r, streamIndexes, expected) {
  // Cabeçalho EBML e o começo do Segment.
  const head = await r.small(0, 64);
  const ebml = header(head, 0);
  if (ebml.id !== ID.EBML || ebml.size === null) fail('não é MKV');
  const segPos = ebml.data + ebml.size;
  const segHead = header(await r.small(segPos, 16), 0);
  if (segHead.id !== ID.Segment) fail('sem Segment');
  const seg = segPos + (segHead.data);

  // Elementos de topo até o primeiro Cluster; o SeekHead diz onde estão os que ficam depois (Cues).
  const at = new Map();
  let pos = seg;
  for (let i = 0; i < 64; i++) {
    const h = header(await r.small(pos, 16), 0);
    if (h.id === ID.Cluster || h.size === null) break;
    if (!at.has(h.id)) at.set(h.id, pos);
    if (h.id === ID.SeekHead) {
      const { buf, h: sh } = await r.element(pos);
      for (const s of children(buf, sh.data, sh.data + sh.size)) {
        if (s.id !== ID.Seek) continue;
        let id = null;
        let p = null;
        for (const x of children(buf, s.data, s.data + s.size)) {
          if (x.id === ID.SeekID) id = uint(buf, x);
          if (x.id === ID.SeekPosition) p = uint(buf, x);
        }
        if (id !== null && p !== null && !at.has(id)) at.set(id, seg + p);
      }
    }
    pos += h.data + h.size;
  }
  if (!at.has(ID.Tracks) || !at.has(ID.Cues)) fail('sem Tracks ou Cues');

  let scale = 1000000; // TimestampScale: ns por unidade de tempo
  if (at.has(ID.Info)) {
    const { buf, h } = await r.element(at.get(ID.Info));
    if (h.id !== ID.Info) fail('Info fora do lugar');
    for (const c of children(buf, h.data, h.data + h.size)) if (c.id === ID.TimestampScale) scale = uint(buf, c);
  }

  const tr = await r.element(at.get(ID.Tracks));
  if (tr.h.id !== ID.Tracks) fail('Tracks fora do lugar');
  const tracks = parseTracks(tr.buf, tr.h);
  // O índice do ffprobe segue a ordem das faixas no arquivo; com uma faixa de tipo raro, poderia não seguir.
  // (O ffmpeg também pula faixas sem CodecID.)
  if (tracks.some(t => ![TYPE_VIDEO, TYPE_AUDIO, TYPE_SUBTITLE].includes(t.type) || !t.codec)) fail('faixa de tipo raro');
  const wanted = new Map(); // número da faixa no MKV → índice do ffprobe
  for (const i of streamIndexes) {
    const t = tracks[i];
    if (!t || t.type !== TYPE_SUBTITLE || !TEXT_CODECS.has(t.codec) || t.unsupported || t.number === null) fail('faixa inesperada');
    wanted.set(t.number, i);
  }
  const byNumber = new Map(tracks.map(t => [t.number, t]));

  const cuesEl = await r.element(at.get(ID.Cues));
  if (cuesEl.h.id !== ID.Cues) fail('Cues fora do lugar');
  const entries = parseCues(cuesEl.buf, cuesEl.h, new Set(wanted.keys()));

  // Lê cada fala na ordem do arquivo, para o pendrive andar só para a frente.
  const all = [];
  for (const [number, list] of entries) for (const e of list) all.push({ number, ...e });
  all.sort((a, b) => a.cluster - b.cluster || a.rel - b.rel);
  const clusters = new Map(); // posição → { data, time }
  const out = new Map([...wanted.values()].map(i => [i, []]));
  const seen = new Set();
  for (const e of all) {
    const key = e.cluster + ':' + e.rel;
    if (seen.has(key + ':' + e.number)) continue; // mesma fala indexada duas vezes
    seen.add(key + ':' + e.number);
    let cl = clusters.get(e.cluster);
    if (!cl) {
      const buf = await r.small(seg + e.cluster, 64);
      const h = header(buf, 0);
      if (h.id !== ID.Cluster) fail('Cluster fora do lugar');
      // O Timestamp vem no começo do Cluster, às vezes depois de um CRC-32 ou de um Void.
      let time = null;
      let off = h.data;
      for (let k = 0; k < 3 && off + 2 < buf.length; k++) {
        const c = header(buf, off);
        if (c.size === null || c.data + c.size > buf.length) break;
        if (c.id === ID.Timestamp) { time = uint(buf, c); break; }
        if (c.id !== ID.CRC32 && c.id !== ID.Void) break;
        off = c.data + c.size;
      }
      cl = { data: seg + e.cluster + h.data, time };
      clusters.set(e.cluster, cl);
    }
    const { buf, h } = await r.element(cl.data + e.rel, 1024 * 1024);
    let block = null;
    let duration = e.duration;
    if (h.id === ID.SimpleBlock) block = buf.subarray(h.data, h.data + h.size);
    else if (h.id === ID.BlockGroup) {
      for (const c of children(buf, h.data, h.data + h.size)) {
        if (c.id === ID.Block) block = buf.subarray(c.data, c.data + c.size);
        if (c.id === ID.BlockDuration) duration = uint(buf, c);
      }
    } else fail('o índice não aponta para uma fala');
    if (!block) fail('bloco vazio');
    const tn = vint(block, 0, false);
    if (tn.value !== e.number) fail('o índice aponta para outra faixa');
    if (block[tn.len + 2] & 0x06) fail('fala com lacing');
    const rel = block.readInt16BE(tn.len);
    const units = cl.time !== null ? cl.time + rel : e.time;
    const track = byNumber.get(e.number);
    const text = payloadText(track, block.subarray(tn.len + 3));
    const start = units * scale / 1e9;
    out.get(wanted.get(e.number)).push({ start, end: duration ? start + duration * scale / 1e9 : null, text });
  }
  for (const [i, cues] of out) {
    // Índice com só parte das falas (o arquivo diz ter mais): melhor o ffmpeg ler tudo.
    if (expected.get(i) && cues.length < expected.get(i)) fail('índice incompleto');
    cues.sort((a, b) => a.start - b.start);
    cues.forEach((c, i) => {
      if (c.end === null) c.end = Math.min(c.start + NO_END, cues[i + 1] ? cues[i + 1].start : Infinity);
    });
  }
  return out;
}

function srtTime(s) {
  const ms = Math.max(0, Math.round(s * 1000));
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return pad(Math.floor(ms / 3600000)) + ':' + pad(Math.floor(ms / 60000) % 60) + ':' + pad(Math.floor(ms / 1000) % 60) + ',' + pad(ms % 1000, 3);
}

/** As falas como um .srt (para guardar no mesmo formato que o ffmpeg grava). */
export function toSrt(cues) {
  return cues.filter(c => c.text)
    .map((c, i) => (i + 1) + '\n' + srtTime(c.start) + ' --> ' + srtTime(c.end) + '\n' + c.text.replace(/\n\s*\n/g, '\n') + '\n')
    .join('\n');
}
