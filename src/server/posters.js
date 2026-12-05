import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { probeDuration } from './media-info.js';

/**
 * @typedef {{ status: 'ok'|'nao-achado'|'erro'|'sem-chave', duration: number|null, tmdbId?: number, poster?: string, rule?: number, failedAt?: number, at: number }} MetaEntry
 * @typedef {{ title: string, year: number|null, path: string }} MovieRef
 */

const TMDB_API = 'https://api.themoviedb.org/3';
const TMDB_IMAGES = 'https://image.tmdb.org/t/p/w342';
const RETRY_AFTER_MS = 10 * 60 * 1000;
// Sobe quando muda a regra de escolha da capa: capas antigas são refeitas.
const POSTER_RULE = 2;
const TIMEOUT_MS = 15000;

const sha16 = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

/** Chave do filme no cache: nome limpo + ano, para sobreviver a mudanças de pasta ou de ponto de montagem. */
export function metaKey(title, year) {
  return sha16(title.toLowerCase() + '|' + (year ?? ''));
}

export class MetadataStore {
  /** @param {string} file @param {Record<string, MetaEntry>} data */
  constructor(file, data) {
    this.file = file;
    this.data = data;
    this.writing = Promise.resolve();
  }

  static async open(file) {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    let data = {};
    try {
      const parsed = JSON.parse(await fsp.readFile(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
    } catch {
      // ausente ou corrompido: começa vazio
    }
    return new MetadataStore(file, data);
  }

  /** @returns {MetaEntry|null} */
  get(key) {
    return Object.hasOwn(this.data, key) ? this.data[key] : null;
  }

  set(key, entry) {
    this.data[key] = entry;
  }

  /** Grava de forma atômica (.tmp + rename). Gravações seguidas ficam em fila. */
  flush() {
    this.writing = this.writing.catch(() => {}).then(async () => {
      const tmp = this.file + '.tmp';
      await fsp.writeFile(tmp, JSON.stringify(this.data, null, 1));
      await fsp.rename(tmp, this.file);
    });
    return this.writing;
  }
}

const ffmpegBin = () => process.env.FFMPEG_PATH || 'ffmpeg';

/** Reduz a imagem para no máximo 300 px de largura, em JPEG, gravando em `dest` (atômico). */
export function resizeWithFfmpeg(buffer, dest) {
  const tmp = dest.replace(/\.jpg$/, '') + '.tmp.jpg';
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegBin(), ['-v', 'error', '-i', 'pipe:0', '-vf', "scale='min(300,iw)':-2", '-q:v', '4', '-y', tmp],
      { stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', d => { stderr += d; });
    child.on('error', reject);
    child.stdin.on('error', () => {}); // ffmpeg pode fechar a entrada cedo ao falhar
    child.on('close', code => {
      if (code === 0) fsp.rename(tmp, dest).then(resolve, reject);
      else fsp.rm(tmp, { force: true }).finally(() => reject(new Error(`ffmpeg saiu com código ${code}: ${stderr.trim().slice(0, 200)}`)));
    });
    child.stdin.end(Buffer.from(buffer));
  });
}

class HttpError extends Error {
  constructor(status) {
    super('TMDB respondeu HTTP ' + status);
    this.status = status;
  }
}

/**
 * Busca duração e capa de cada filme, um por vez e em segundo plano, e guarda tudo em disco.
 * Nada aqui lança para fora: falhas viram `nao-achado` (definitivo) ou `erro` (tenta de novo depois).
 */
export class PosterService {
  constructor({ store, postersDir, tmdbKey, fetch = globalThis.fetch, resize = resizeWithFfmpeg, probe = probeDuration,
    onChange = () => {}, log = console.error, pauseMs = 250, now = Date.now }) {
    Object.assign(this, { store, postersDir, tmdbKey: tmdbKey || null, fetch, resize, probe, onChange, log, pauseMs, now });
    /** @type {Map<string, MovieRef>} */
    this.queue = new Map();
    this.running = false;
    this.waiters = [];
  }

  /** @param {MovieRef} movie */
  #needsWork(key) {
    const e = this.store.get(key);
    if (!e) return true;
    if (e.status === 'erro') return this.now() - e.at > RETRY_AFTER_MS;
    // Filmes vistos antes de existir a chave: buscam assim que ela for configurada.
    if (e.status === 'sem-chave') return Boolean(this.tmdbKey);
    if (e.status === 'ok') {
      if (!e.poster || !fs.existsSync(path.join(this.postersDir, e.poster))) return true;
      // Capa de uma regra antiga: refaz, mas espera depois de uma tentativa que falhou.
      return e.rule !== POSTER_RULE && (!e.failedAt || this.now() - e.failedAt > RETRY_AFTER_MS);
    }
    return false;
  }

  /** Põe na fila os filmes sem metadados (ou com erro antigo). Não espera o processamento. */
  enqueue(movies) {
    for (const m of movies) {
      const key = metaKey(m.title, m.year);
      if (!this.queue.has(key) && this.#needsWork(key)) this.queue.set(key, m);
    }
    if (this.queue.size && !this.running) this.#run();
  }

  /** @returns {{ duration: number|null, poster: string|null }} */
  info(movie) {
    const e = this.store.get(metaKey(movie.title, movie.year));
    if (!e) return { duration: null, poster: null };
    const ok = e.status === 'ok' && e.poster && fs.existsSync(path.join(this.postersDir, e.poster));
    return { duration: e.duration ?? null, poster: ok ? e.poster : null };
  }

  /** Resolve quando a fila esvazia. */
  idle() {
    if (!this.running && !this.queue.size) return Promise.resolve();
    return new Promise(resolve => this.waiters.push(resolve));
  }

  async #run() {
    this.running = true;
    while (this.queue.size) {
      const [key, movie] = this.queue.entries().next().value;
      try {
        await this.#process(key, movie);
      } catch (err) {
        this.log('Capas: falha inesperada em', movie.title, this.#safe(err));
      }
      this.queue.delete(key);
      if (this.queue.size && this.pauseMs) await new Promise(r => setTimeout(r, this.pauseMs));
    }
    this.running = false;
    this.waiters.splice(0).forEach(r => r());
  }

  async #process(key, movie) {
    const duration = await this.probe(movie.path);
    const old = this.store.get(key);
    const hadPoster = old && old.status === 'ok' && old.poster;
    const save = async entry => {
      // Se a capa antiga ainda vale e a nova busca não deu certo, fica com a antiga.
      if (hadPoster && entry.status !== 'ok') {
        entry = entry.status === 'erro'
          ? { ...old, failedAt: this.now() }
          : { ...old, rule: POSTER_RULE }; // nada melhor no TMDB: a antiga passa a valer
      }
      this.store.set(key, { ...entry, duration, at: this.now() });
      await this.store.flush().catch(err => this.log('Capas: não consegui gravar os metadados:', this.#safe(err)));
      this.onChange(); // duração e capa novas chegam às telas abertas
    };
    if (!this.tmdbKey) return save({ status: 'sem-chave' });

    try {
      let results = await this.#search(movie.title, movie.year);
      if (!results.length && movie.year) results = await this.#search(movie.title, null);
      if (!results.length) return save({ status: 'nao-achado' });

      const found = results[0];
      // Capa principal: a do idioma original do filme (inglês, coreano...), não a traduzida.
      let chosen = null;
      if (found.original_language) {
        try {
          const details = await this.#tmdb(`/movie/${found.id}`, { language: found.original_language });
          chosen = details.poster_path || null;
        } catch (err) {
          this.log('Capas: sem detalhes de', movie.title + ', usando a capa da busca:', this.#safe(err));
        }
      }
      chosen = chosen || found.poster_path;
      if (!chosen) return save({ status: 'nao-achado', tmdbId: found.id });

      const res = await this.fetch(TMDB_IMAGES + chosen, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new HttpError(res.status);
      const buffer = await res.arrayBuffer();
      const poster = sha16(key + chosen) + '.jpg';
      await fsp.mkdir(this.postersDir, { recursive: true });
      await this.resize(buffer, path.join(this.postersDir, poster));
      await save({ status: 'ok', tmdbId: found.id, poster, rule: POSTER_RULE });
      // Capa trocada (regra nova): apaga o arquivo antigo para não acumular.
      if (old && old.poster && old.poster !== poster) await fsp.rm(path.join(this.postersDir, old.poster), { force: true }).catch(() => {});
    } catch (err) {
      this.log('Capas: não consegui buscar', movie.title + ':', this.#safe(err));
      await save({ status: 'erro' });
    }
  }

  async #search(title, year) {
    const data = await this.#tmdb('/search/movie', { query: title, year, language: 'pt-BR', include_adult: 'false' });
    return Array.isArray(data.results) ? data.results : [];
  }

  async #tmdb(pathname, params) {
    const url = new URL(TMDB_API + pathname);
    for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, String(v));
    const headers = { accept: 'application/json' };
    // Chave v3 (curta) vai na URL; token v4 (longo) vai no cabeçalho.
    if (this.tmdbKey.length > 40) headers.Authorization = 'Bearer ' + this.tmdbKey;
    else url.searchParams.set('api_key', this.tmdbKey);
    const res = await this.fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new HttpError(res.status);
    return res.json();
  }

  /** Mensagem de erro sem a chave do TMDB. */
  #safe(err) {
    const msg = String(err?.message ?? err);
    return this.tmdbKey ? msg.split(this.tmdbKey).join('***') : msg;
  }
}
