import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { scanLibrary } from './library.js';
import { listSubtitles, getCues } from './subtitles/index.js';
import { createPrefetcher } from './subtitles/prefetch.js';
import { addressInfo, qrSvg } from './address.js';
import { initialState, applyCommand, applyStatus, withTvConnected, loadCommandFor } from './session.js';

const VIDEO_MIME = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska',
  '.webm': 'video/webm', '.mov': 'video/quicktime',
};
const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
};
// Fontes não mudam: a TV baixa uma vez só.
const LONG_CACHE = new Set(['.woff2', '.ttf']);
const POSTER_RE = /^[0-9a-f]{16}\.jpg$/;
const LIBRARY_NOTICE_MS = 1000;
const RESCAN_AFTER_MS = 30_000;
const FLUSH_EVERY_MS = 10_000;
const HEARTBEAT_MS = 15_000;

function sendJson(res, status, body, headers) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(data);
}

const notFound = (res, what = 'não encontrado') => sendJson(res, 404, { error: what });

function pipeFile(res, file, options) {
  const stream = fs.createReadStream(file, options);
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

function sendVideo(req, res, file) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return notFound(res, 'arquivo de vídeo não encontrado');
  }
  if (!stat.isFile()) return notFound(res, 'arquivo de vídeo não encontrado');
  const size = stat.size;
  const headers = {
    'Content-Type': VIDEO_MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
  };
  const m = /^bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (!m || (!m[1] && !m[2])) {
    res.writeHead(200, { ...headers, 'Content-Length': size });
    return req.method === 'HEAD' ? res.end() : pipeFile(res, file);
  }
  let start;
  let end;
  if (m[1]) {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  } else {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  }
  if (start >= size || start > end) {
    res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` });
    return res.end();
  }
  res.writeHead(206, { ...headers, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}` });
  return req.method === 'HEAD' ? res.end() : pipeFile(res, file, { start, end });
}

/** Serve um arquivo de `root`, recusando caminhos que saiam dela. */
function sendStatic(res, root, relPath) {
  const base = path.resolve(root);
  const file = path.resolve(base, '.' + path.sep + (relPath || 'index.html'));
  if (file !== base && !file.startsWith(base + path.sep)) return notFound(res);
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return notFound(res);
  }
  const target = stat.isDirectory() ? path.join(file, 'index.html') : file;
  if (!fs.existsSync(target)) return notFound(res);
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, {
    'Content-Type': STATIC_MIME[ext] || 'application/octet-stream',
    'Cache-Control': LONG_CACHE.has(ext) ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  pipeFile(res, target);
}

/** Serve uma capa já reduzida. Só aceita nomes gerados pelo PosterService (16 hex + .jpg). */
function sendPoster(res, postersDir, name) {
  if (!postersDir || !POSTER_RE.test(name)) return notFound(res);
  const file = path.join(postersDir, name);
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return notFound(res);
  }
  if (!stat.isFile()) return notFound(res);
  // O nome muda quando a capa muda, então pode ficar em cache por muito tempo.
  res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': stat.size, 'Cache-Control': 'public, max-age=2592000, immutable' });
  pipeFile(res, file);
}

/**
 * @param {{ folders: string[], progress: import('./progress.js').ProgressStore, webRoot: string,
 *   posters?: import('./posters.js').PosterService|null, prefetchSubtitles?: boolean,
 *   legacy?: { js: string, css: string }|null }} options
 */
export async function createApp({ folders, progress, webRoot, posters = null, prefetchSubtitles = true, legacy = null }) {
  let movies = [];
  let byId = new Map();
  let lastScan = 0;
  let state = initialState();

  // Legendas embutidas lidas antes, só sem filme aberto na TV. Pausado conta como aberto: senão a
  // leitura recomeçaria do zero a cada pausa e seria cortada ao voltar o filme.
  const playingPath = () => (state.movieId && state.tvConnected && byId.get(state.movieId)?.path) || null;
  const prefetcher = prefetchSubtitles ? createPrefetcher({ playingPath }) : null;

  async function rescan() {
    movies = await scanLibrary(folders);
    byId = new Map(movies.map(m => [m.id, m]));
    lastScan = Date.now();
    posters?.enqueue(movies); // em segundo plano: não segura a resposta
    prefetcher?.enqueue(movies.map(m => m.path));
  }

  function movieJson(m) {
    const info = posters ? posters.info(m) : { duration: null, poster: null };
    return {
      id: m.id, title: m.title, year: m.year, duration: info.duration,
      poster: info.poster ? '/posters/' + info.poster : null, progress: progress.get(m.id),
    };
  }
  await rescan();

  async function findMovie(id) {
    if (!byId.has(id) && Date.now() - lastScan > 2000) await rescan();
    return byId.get(id) || null;
  }

  // ---------- Sessão e WebSocket ----------
  const tvs = new Set();
  const clients = new Set();
  let lastFlush = 0;

  function send(ws, msg) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  }

  function broadcastState() {
    prefetcher?.update(); // filme começou ou parou: segura ou solta a leitura antecipada
    for (const ws of clients) send(ws, { type: 'state', state });
  }

  // Capas novas: avisa as páginas para recarregarem a lista, agrupando avisos seguidos.
  let libraryTimer = null;
  function noticeLibrary() {
    if (libraryTimer) return;
    libraryTimer = setTimeout(() => {
      libraryTimer = null;
      for (const ws of clients) send(ws, { type: 'library' });
    }, LIBRARY_NOTICE_MS);
    libraryTimer.unref?.();
  }
  if (posters) posters.onChange = noticeLibrary;

  function saveProgress(force) {
    if (!state.movieId) return;
    progress.update(state.movieId, {
      position: state.position, duration: state.duration, subtitleId: state.subtitleId, offset: state.offset,
      offsets: state.offsets,
    });
    if (force || Date.now() - lastFlush >= FLUSH_EVERY_MS) {
      lastFlush = Date.now();
      progress.flush().catch(err => console.error('Erro ao gravar progresso:', err.message));
    }
  }

  function handleCommand(command) {
    if (!command || typeof command !== 'object') return;
    if (command.type === 'play') {
      const movie = byId.get(command.movieId);
      if (!movie) return; // filme desconhecido
      // O atraso vem do que está gravado para a legenda escolhida (não do que a página mandou).
      const offsets = progress.offsetsOf(movie.id);
      const id = typeof command.subtitleId === 'string' ? command.subtitleId : null;
      command = { ...command, title: movie.title, offsets, offset: id && Object.hasOwn(offsets, id) ? offsets[id] : 0 };
    }
    if (command.type === 'stop') saveProgress(true);
    const result = applyCommand(state, command);
    state = result.state;
    if (result.toTv) for (const tv of tvs) send(tv, { type: 'command', command: result.toTv });
    if (command.type === 'setSubtitle' || command.type === 'setOffset' || command.type === 'nudgeOffset') saveProgress(true);
  }

  /**
   * A TV conta, no hello, o que está tocando. Se o servidor reiniciou (sem sessão), adota o filme;
   * se é o mesmo filme, a posição da TV vale mais que a do último status (que pode ter 5 s de atraso).
   */
  function adoptTvCurrent(current) {
    if (!current || typeof current !== 'object' || !byId.has(current.movieId)) return;
    if (!state.movieId) {
      const movie = byId.get(current.movieId);
      state = applyCommand(state, {
        type: 'play', movieId: movie.id, title: movie.title,
        subtitleId: current.subtitleId, offset: current.offset, startAt: current.position,
        offsets: progress.offsetsOf(movie.id),
      }).state;
    }
    if (state.movieId === current.movieId) state = applyStatus(state, current);
  }

  function handleStatus(msg) {
    if (msg.movieId && msg.movieId !== state.movieId) return; // status atrasado de outro filme
    const wasPaused = state.paused;
    state = applyStatus(state, msg);
    saveProgress(state.paused && !wasPaused);
  }

  const wss = new WebSocketServer({ noServer: true });
  wss.on('connection', ws => {
    clients.add(ws);
    ws.role = null;
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('message', data => {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'hello') {
        ws.role = msg.role === 'tv' ? 'tv' : 'remote';
        if (ws.role === 'tv') {
          tvs.add(ws);
          state = withTvConnected(state, true);
          adoptTvCurrent(msg.current);
          const load = loadCommandFor(state);
          if (load) send(ws, { type: 'command', command: load });
        }
      } else if (msg.type === 'command') {
        handleCommand(msg.command);
      } else if (msg.type === 'status' && ws.role === 'tv') {
        handleStatus(msg);
      } else {
        return;
      }
      broadcastState();
    });
    ws.on('close', () => {
      clients.delete(ws);
      if (tvs.delete(ws) && tvs.size === 0) {
        saveProgress(true);
        state = { ...withTvConnected(state, false), paused: true, sync: null };
        broadcastState();
      }
    });
    ws.on('error', () => {});
    send(ws, { type: 'state', state });
  });

  // ---------- HTTP ----------
  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return notFound(res);
    }
    const parts = url.pathname.split('/').filter(Boolean);

    if (parts[0] === 'api') {
      // Endereço para digitar na TV e QR para abrir o controle no celular (página /endereco.html).
      if (req.method === 'GET' && parts[1] === 'address' && parts.length === 2) {
        return sendJson(res, 200, addressInfo(req.socket.localPort));
      }
      if (req.method === 'GET' && parts[1] === 'address' && parts.length === 3 && parts[2] === 'qr.svg') {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
        return res.end(qrSvg(addressInfo(req.socket.localPort).phone));
      }
      // /tv/diag.html manda o que testou (recursos, teclas) para o log: dá para ler sem copiar da tela da TV.
      if (req.method === 'GET' && parts.length === 2 && parts[1] === 'diag') {
        console.log('Diagnóstico da TV:', String(url.searchParams.get('m') || '').slice(0, 500));
        res.writeHead(204);
        return res.end();
      }
      if (req.method === 'GET' && parts.length === 2 && parts[1] === 'movies') {
        if (Date.now() - lastScan > RESCAN_AFTER_MS) await rescan();
        return sendJson(res, 200, movies.map(movieJson));
      }
      if (req.method === 'POST' && parts.length === 2 && parts[1] === 'rescan') {
        await rescan();
        res.writeHead(204);
        return res.end();
      }
      if (req.method === 'GET' && parts[1] === 'movies' && parts[3] === 'subtitles') {
        const movie = await findMovie(parts[2]);
        if (!movie) return notFound(res, 'filme não encontrado');
        if (parts.length === 4) {
          // Com outro filme aberto na TV, não lê o pendrive por baixo dele.
          const open = playingPath();
          const options = await listSubtitles(movie.path, { prefetch: !open || open === movie.path });
          return sendJson(res, 200, options.map(({ path: _p, ...rest }) => rest));
        }
        if (parts.length === 6 && parts[5] === 'cues') {
          let subId;
          try {
            subId = decodeURIComponent(parts[4]);
          } catch {
            return notFound(res, 'legenda não encontrada');
          }
          try {
            const { cues, done, upTo } = await getCues(movie.path, subId);
            // Faixa embutida ainda saindo do arquivo: a TV pede de novo daqui a pouco.
            const partial = done ? {} : { 'X-Subtitle-Partial': '1', 'X-Subtitle-Up-To': String(Math.floor(upTo)) };
            return sendJson(res, 200, cues, partial);
          } catch (err) {
            if (err.message === 'SUBTITLE_NOT_FOUND') return notFound(res, 'legenda não encontrada');
            if (err.message === 'EXTRACTION_FAILED') return sendJson(res, 503, { error: 'não consegui tirar a legenda do arquivo' });
            throw err;
          }
        }
      }
      return notFound(res);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return notFound(res);

    if (parts[0] === 'posters') return sendPoster(res, posters?.postersDir, parts.length === 2 ? parts[1] : '');
    if (parts[0] === 'media' && parts.length === 2) {
      const movie = await findMovie(parts[1]);
      if (!movie) return notFound(res, 'filme não encontrado');
      return sendVideo(req, res, movie.path);
    }
    // Versão para a TV antiga, gerada ao ligar (src/server/legacy.js); sem ela, 404.
    if (pathname === '/tv/tv.legacy.js' || pathname === '/tv/legacy.css') {
      if (!legacy) return notFound(res);
      const js = pathname.endsWith('.js');
      res.writeHead(200, { 'Content-Type': STATIC_MIME[js ? '.js' : '.css'], 'Cache-Control': 'no-cache' });
      return res.end(js ? legacy.js : legacy.css);
    }
    if (pathname === '/tv' || pathname.startsWith('/tv/')) return sendStatic(res, path.join(webRoot, 'tv'), pathname.slice(4));
    if (pathname.startsWith('/shared/')) return sendStatic(res, path.join(webRoot, 'shared'), pathname.slice(8));
    return sendStatic(res, path.join(webRoot, 'remote'), pathname.slice(1));
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(err => {
      console.error('Erro em', req.url, err);
      if (!res.headersSent) sendJson(res, 500, { error: 'erro interno' });
      else res.destroy();
    });
  });

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    try {
      if (new URL(req.url, 'http://x').pathname !== '/ws') return socket.destroy();
      wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
    } catch {
      socket.destroy();
    }
  });

  // Heartbeat: uma TV que caiu do Wi-Fi sem fechar a conexão é dada como desconectada.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.alive === false) { ws.terminate(); continue; }
      ws.alive = false;
      try { ws.ping(); } catch { /* fechando */ }
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();
  server.on('close', () => {
    clearInterval(heartbeat);
    clearTimeout(libraryTimer);
    for (const ws of wss.clients) ws.terminate();
  });

  return { server, rescan };
}
