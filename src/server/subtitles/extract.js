import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readMkvSubtitles, toSrt } from './mkv.js';
import { listEmbeddedSubtitles } from './embedded.js';

// Primeiro tenta a leitura rápida do MKV (mkv.js): pelo índice do arquivo, pula direto para cada
// fala, em segundos. Se não der, o ffmpeg lê o arquivo inteiro (num pendrive, 1 a 3 minutos), com
// todas as faixas numa leitura só, gravadas aos poucos (a legenda do começo do filme fica pronta em
// segundos). Nos dois casos, o resultado fica guardado em disco para as próximas vezes.

const ffmpegBin = () => process.env.FFMPEG_PATH || 'ffmpeg';
const DONE_FILE = 'pronto.json';

let root = path.join(os.tmpdir(), 'filmes-tv-legendas-' + (process.getuid ? process.getuid() : 0));

/** Pasta onde as faixas extraídas ficam guardadas (uma subpasta por arquivo de vídeo). */
export function setExtractDir(dir) {
  root = dir;
}

/**
 * @typedef {{ dir: string, videoPath: string, background: boolean, upTo: number, done: boolean, failed: boolean, cancelled: boolean,
 *   proc: import('node:child_process').ChildProcess|null, ready: Promise<void>, finished: Promise<void> }} Job
 */

/** @type {Map<string, Job>} */
const jobs = new Map();
/** @type {Job|null} só uma leitura do pendrive por vez */
let running = null;
// Extração que falhou: não tenta de novo a cada pedido da TV (o ffmpeg releria o arquivo inteiro).
const failures = new Map(); // pasta → quando falhou
const RETRY_FAILED_MS = 10 * 60 * 1000;
// ffmpeg travado (ex.: pendrive arrancado) não pode ocupar a vaga para sempre.
const FFMPEG_TIMEOUT_MS = 15 * 60 * 1000;

async function dirFor(videoPath) {
  const st = await fs.stat(videoPath);
  const hash = crypto.createHash('sha1').update(videoPath + '\0' + st.size + '\0' + st.mtimeMs).digest('hex');
  return path.join(root, hash.slice(0, 16));
}

function cancel(job) {
  job.cancelled = true;
  if (jobs.get(job.dir) === job) jobs.delete(job.dir);
  if (job.proc) job.proc.kill('SIGKILL');
}

/**
 * Começa (ou reaproveita) a extração das faixas `indexes` do vídeo.
 * Sem `urgent`, não atrapalha outra extração em andamento (devolve null) e fica marcada como
 * leitura de fundo, que `cancelBackground` interrompe quando um filme começa a tocar.
 * Com `urgent` (a TV pediu a legenda), interrompe a extração de outro filme.
 * @returns {Promise<Job|null>}
 */
export async function ensureExtraction(videoPath, indexes, urgent) {
  const dir = await dirFor(videoPath);
  const known = jobs.get(dir);
  if (known) {
    if (urgent) known.background = false; // a TV precisa dela: não é mais de fundo
    await known.ready;
    return known;
  }
  if (!urgent && running && running.dir !== dir) return null;
  if (Date.now() - (failures.get(dir) || -Infinity) < RETRY_FAILED_MS) {
    return { dir, videoPath, background: !urgent, upTo: 0, done: false, failed: true, cancelled: false,
      proc: null, ready: Promise.resolve(), finished: Promise.resolve() };
  }
  let finish;
  /** @type {Job} */
  const job = {
    dir, videoPath, background: !urgent, upTo: 0, done: false, failed: false, cancelled: false, proc: null,
    ready: Promise.resolve(), finished: new Promise(r => { finish = r; }),
  };
  jobs.set(dir, job);
  job.ready = prepare(job, videoPath, indexes, finish).catch(err => {
    job.failed = !job.cancelled;
    if (job.failed) failures.set(dir, Date.now());
    if (jobs.get(dir) === job) jobs.delete(dir);
    if (running === job) running = null;
    finish();
    if (!job.cancelled) console.error('Legendas: não consegui extrair:', err.message);
  });
  await job.ready;
  return job;
}

async function prepare(job, videoPath, indexes, finish) {
  try {
    await fs.access(path.join(job.dir, DONE_FILE));
    job.done = true;
    job.upTo = Infinity;
    finish();
    return;
  } catch { /* ainda não extraído */ }
  if (running && running !== job) {
    // Leitura de fundo não passa na frente de outra (ex.: a TV pediu a legenda nesse meio-tempo).
    if (job.background) {
      cancel(job);
      throw new Error('cancelada');
    }
    cancel(running);
  }
  running = job;
  await fs.rm(job.dir, { recursive: true, force: true });
  await fs.mkdir(job.dir, { recursive: true });
  if (job.cancelled) throw new Error('cancelada');
  if (/\.(mkv|webm)$/i.test(videoPath)) {
    // Quantas falas o arquivo diz ter em cada faixa: o índice tem que ter todas.
    const expected = new Map((await listEmbeddedSubtitles(videoPath)).filter(o => o.frames).map(o => [o.streamIndex, o.frames]));
    const fast = await readMkvSubtitles(videoPath, indexes, expected);
    if (job.cancelled) throw new Error('cancelada');
    if (fast) {
      for (const [i, cues] of fast) await fs.writeFile(path.join(job.dir, i + '.srt'), toSrt(cues));
      if (job.cancelled) throw new Error('cancelada'); // a pasta pode já ser de outra extração
      await fs.writeFile(path.join(job.dir, DONE_FILE), JSON.stringify({ video: videoPath, indexes, fast: true }));
      job.done = true;
      job.upTo = Infinity;
      if (running === job) running = null;
      finish();
      return;
    }
  }
  const args = ['-v', 'error', '-nostdin', '-nostats', '-y', '-i', videoPath, '-progress', 'pipe:1'];
  for (const i of indexes) {
    args.push('-map', '0:' + i, '-c:s', 'srt', '-flush_packets', '1', '-f', 'srt', path.join(job.dir, i + '.srt'));
  }
  const proc = spawn(ffmpegBin(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
  job.proc = proc;
  const timer = setTimeout(() => { errText = 'demorou demais'; proc.kill('SIGKILL'); }, FFMPEG_TIMEOUT_MS);
  timer.unref?.();
  let errText = '';
  let line = '';
  proc.stdout.on('data', chunk => {
    const lines = (line + chunk.toString()).split('\n');
    line = lines.pop();
    for (const l of lines) {
      const m = /^out_time_us=(\d+)/.exec(l);
      if (m) job.upTo = Number(m[1]) / 1e6;
    }
  });
  proc.stderr.on('data', chunk => { errText = (errText + chunk.toString()).slice(-500); });
  proc.on('error', err => { errText = err.message; });
  proc.on('close', async code => {
    clearTimeout(timer);
    job.proc = null;
    if (running === job) running = null;
    if (code === 0 && !job.cancelled) {
      await fs.writeFile(path.join(job.dir, DONE_FILE), JSON.stringify({ video: videoPath, indexes })).catch(() => {});
      job.done = true;
      job.upTo = Infinity;
    } else {
      job.failed = !job.cancelled;
      if (job.failed) failures.set(job.dir, Date.now());
      if (jobs.get(job.dir) === job) jobs.delete(job.dir);
      if (!job.cancelled) console.error('Legendas: o ffmpeg falhou:', errText.trim() || 'código ' + code);
    }
    finish();
  });
}

/**
 * O que já saiu da faixa `index`: o texto srt, se a extração terminou e até que ponto do filme
 * (em segundos) ela já leu.
 * @returns {Promise<{ text: Buffer, done: boolean, upTo: number }>}
 */
export async function readExtracted(videoPath, index, indexes) {
  const job = await ensureExtraction(videoPath, indexes, true);
  if (!job || job.failed || job.cancelled) throw new Error('EXTRACTION_FAILED');
  // Lidos antes do arquivo: o texto tem pelo menos isso.
  const done = job.done;
  const upTo = job.upTo;
  let text;
  try {
    text = await fs.readFile(path.join(job.dir, index + '.srt'));
  } catch {
    text = Buffer.alloc(0);
  }
  return { text, done, upTo };
}

/** Espera a extração inteira terminar (usado pelos testes e por quem precisa da faixa completa). */
export async function waitExtraction(videoPath, indexes) {
  const job = await ensureExtraction(videoPath, indexes, true);
  if (job) await job.finished;
}

/**
 * Um filme começou a tocar: a leitura de fundo de outro filme para, para não disputar o pendrive
 * com o vídeo. Devolve true se parou alguma.
 */
export function cancelBackground(playingPath) {
  if (!running || !running.background || running.videoPath === playingPath) return false;
  cancel(running);
  return true;
}
