import fs from 'node:fs/promises';
import path from 'node:path';

/** `offsets`: atraso de cada legenda (id → segundos). @typedef {{ position: number, duration: number, subtitleId: string|null, offset: number, offsets?: Record<string, number>, updatedAt: number }} Progress */

const WATCHED_RATIO = 0.95;
const MIN_POSITION = 10;

export class ProgressStore {
  /** @param {string} dataFile @param {Record<string, Progress>} data */
  constructor(dataFile, data) {
    this.dataFile = dataFile;
    this.data = data;
    this.writing = Promise.resolve();
  }

  static async open(dataFile) {
    await fs.mkdir(path.dirname(dataFile), { recursive: true });
    let data = {};
    try {
      const parsed = JSON.parse(await fs.readFile(dataFile, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
    } catch {
      // ausente ou corrompido: começa vazio
    }
    return new ProgressStore(dataFile, data);
  }

  /** @returns {Progress|null} */
  get(movieId) {
    return Object.hasOwn(this.data, movieId) ? this.data[movieId] : null;
  }

  update(movieId, { position, duration, subtitleId, offset, offsets }) {
    const prev = this.get(movieId) || { position: 0, duration: 0, subtitleId: null, offset: 0, updatedAt: 0 };
    const next = { ...prev, subtitleId: subtitleId ?? null, offset: Number(offset) || 0, updatedAt: Date.now() };
    if (offsets) next.offsets = { ...offsets };
    if (duration > 0) next.duration = duration;
    if (duration > 0 && position / duration >= WATCHED_RATIO) next.position = 0;
    else if (position >= MIN_POSITION) next.position = position;
    this.data[movieId] = next;
  }

  /** Atraso de cada legenda do filme. Progresso antigo (um atraso só) vale para a legenda dele. */
  offsetsOf(movieId) {
    const p = this.get(movieId);
    if (!p) return {};
    if (p.offsets && typeof p.offsets === 'object') return { ...p.offsets };
    return p.subtitleId && p.offset ? { [p.subtitleId]: p.offset } : {};
  }

  all() {
    return this.data;
  }

  /** Grava de forma atômica (.tmp + rename). Gravações seguidas ficam em fila. */
  flush() {
    this.writing = this.writing.catch(() => {}).then(async () => {
      const tmp = this.dataFile + '.tmp';
      await fs.writeFile(tmp, JSON.stringify(this.data, null, 1));
      await fs.rename(tmp, this.dataFile);
    });
    return this.writing;
  }
}
