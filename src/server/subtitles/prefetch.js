import fs from 'node:fs/promises';
import { listEmbeddedSubtitles } from './embedded.js';
import { ensureExtraction, cancelBackground } from './extract.js';

// Leitura antecipada: ao achar um filme novo com legendas embutidas, as faixas saem do arquivo em
// segundo plano (um filme por vez e só sem filme aberto na TV), para estarem prontas na hora de assistir.

const RETRY_MS = 30_000; // outra extração em andamento: tenta de novo depois

/**
 * @param {{ playingPath: () => string|null }} options `playingPath`: o arquivo do filme aberto na TV, ou null.
 */
export function createPrefetcher({ playingPath }) {
  /** @type {string[]} */
  let queue = [];
  const handled = new Set(); // caminho + tamanho + data: arquivos já resolvidos (prontos ou sem faixa)
  let looping = false;
  let retryTimer = null;

  async function keyOf(videoPath) {
    const st = await fs.stat(videoPath);
    return videoPath + '\0' + st.size + '\0' + st.mtimeMs;
  }

  function retryLater() {
    if (retryTimer) return;
    retryTimer = setTimeout(() => { retryTimer = null; kick(); }, RETRY_MS);
    retryTimer.unref?.();
  }

  async function kick() {
    if (looping) return;
    looping = true;
    try {
      while (queue.length && !playingPath()) {
        const videoPath = queue[0];
        let key;
        try {
          key = await keyOf(videoPath);
        } catch {
          queue.shift(); // sumiu (pendrive tirado)
          continue;
        }
        if (handled.has(key)) {
          queue.shift();
          continue;
        }
        const indexes = (await listEmbeddedSubtitles(videoPath)).map(o => o.streamIndex);
        if (!indexes.length) {
          handled.add(key);
          queue.shift();
          continue;
        }
        if (playingPath()) break;
        const job = await ensureExtraction(videoPath, indexes, false).catch(() => null);
        if (!job) {
          retryLater();
          break;
        }
        await job.finished;
        if (job.cancelled) {
          // Um filme começou a tocar (volta quando ele parar) ou a TV pediu outro filme.
          if (!playingPath()) retryLater();
          break;
        }
        handled.add(key); // pronto, ou falhou: não insiste até o arquivo mudar
        queue.shift();
      }
    } catch (err) {
      console.error('Legendas: leitura antecipada falhou:', err.message);
    } finally {
      looping = false;
    }
  }

  return {
    /** Lista de filmes (re)lida: os ainda não resolvidos entram na fila. */
    enqueue(paths) {
      queue = [...new Set([...queue, ...paths])];
      kick();
    },
    /** A sessão mudou: com filme tocando, para a leitura de fundo; sem filme, continua a fila. */
    update() {
      const playing = playingPath();
      if (playing) cancelBackground(playing);
      else kick();
    },
  };
}
