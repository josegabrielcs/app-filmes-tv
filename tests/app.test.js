import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../src/server/app.js';
import { ProgressStore } from '../src/server/progress.js';
import { movieId } from '../src/server/library.js';

const BYTES = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));

async function setup(opts = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'app-'));
  const videoPath = path.join(dir, 'Ação [2002].mp4');
  await fs.writeFile(videoPath, BYTES);
  await fs.writeFile(path.join(dir, 'Acao 2002.srt'), '1\n00:00:01,000 --> 00:00:02,000\nOlá\n');
  const webRoot = path.join(dir, 'web');
  await fs.mkdir(path.join(webRoot, 'tv'), { recursive: true });
  await fs.mkdir(path.join(webRoot, 'remote'), { recursive: true });
  await fs.writeFile(path.join(webRoot, 'tv', 'index.html'), '<p>tv</p>');
  await fs.writeFile(path.join(webRoot, 'remote', 'index.html'), '<p>remote</p>');
  await fs.writeFile(path.join(dir, 'segredo.txt'), 'não');
  const progress = await ProgressStore.open(path.join(dir, 'data', 'progress.json'));
  const posters = opts.posters ? await opts.posters(dir) : undefined;
  const app = await createApp({ folders: [dir, path.join(dir, 'nao-existe')], progress, webRoot, posters, prefetchSubtitles: false, legacy: opts.legacy });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const id = movieId(videoPath);
  const clients = [];
  const t = {
    dir, videoPath, id, base, progress, app, posters,
    async connect(role) {
      const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
      ws.messages = [];
      ws.on('message', d => ws.messages.push(JSON.parse(d)));
      await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
      ws.send(JSON.stringify({ type: 'hello', role }));
      clients.push(ws);
      return ws;
    },
    async close() {
      for (const ws of clients) ws.terminate();
      await new Promise(r => app.server.close(r));
    },
  };
  return t;
}

async function waitFor(ws, pred, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const m = ws.messages.find(pred);
    if (m) return m;
    await new Promise(r => setTimeout(r, 10));
  }
  throw new Error('mensagem não chegou: ' + JSON.stringify(ws.messages));
}

const lastState = ws => [...ws.messages].reverse().find(m => m.type === 'state')?.state;

test('lista filmes com progresso', async () => {
  const t = await setup();
  try {
    t.progress.update(t.id, { position: 600, duration: 6000, subtitleId: null, offset: 0 });
    const res = await fetch(t.base + '/api/movies');
    assert.equal(res.status, 200);
    const movies = await res.json();
    assert.equal(movies.length, 1);
    assert.equal(movies[0].id, t.id);
    assert.equal(movies[0].title, 'Ação');
    assert.equal(movies[0].progress.position, 600);
    assert.equal(movies[0].path, undefined);
  } finally { await t.close(); }
});

test('endereço para a TV e QR do celular', async () => {
  const t = await setup();
  try {
    const info = await (await fetch(t.base + '/api/address')).json();
    assert.ok(info.tv.endsWith(':' + new URL(t.base).port + '/tv'));
    const qr = await fetch(t.base + '/api/address/qr.svg');
    assert.equal(qr.headers.get('content-type'), 'image/svg+xml');
    assert.match(await qr.text(), /^<svg/);
  } finally { await t.close(); }
});

test('rescan acha filme novo', async () => {
  const t = await setup();
  try {
    await fs.writeFile(path.join(t.dir, 'Novo.mkv'), 'x');
    assert.equal((await fetch(t.base + '/api/rescan', { method: 'POST' })).status, 204);
    const movies = await (await fetch(t.base + '/api/movies')).json();
    assert.deepEqual(movies.map(m => m.title), ['Ação', 'Novo']);
  } finally { await t.close(); }
});

test('vídeo sem Range devolve 200 inteiro', async () => {
  const t = await setup();
  try {
    const res = await fetch(`${t.base}/media/${t.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'video/mp4');
    assert.equal(res.headers.get('accept-ranges'), 'bytes');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), BYTES);
  } finally { await t.close(); }
});

test('Range devolve 206 com os bytes certos', async () => {
  const t = await setup();
  try {
    const res = await fetch(`${t.base}/media/${t.id}`, { headers: { Range: 'bytes=10-19' } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-range'), 'bytes 10-19/1000');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), BYTES.subarray(10, 20));
    const open = await fetch(`${t.base}/media/${t.id}`, { headers: { Range: 'bytes=990-' } });
    assert.equal(open.headers.get('content-range'), 'bytes 990-999/1000');
    const suffix = await fetch(`${t.base}/media/${t.id}`, { headers: { Range: 'bytes=-5' } });
    assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), BYTES.subarray(995));
  } finally { await t.close(); }
});

test('Range fora do intervalo → 416', async () => {
  const t = await setup();
  try {
    const res = await fetch(`${t.base}/media/${t.id}`, { headers: { Range: 'bytes=5000-6000' } });
    assert.equal(res.status, 416);
    assert.equal(res.headers.get('content-range'), 'bytes */1000');
  } finally { await t.close(); }
});

test('arquivo removido depois da varredura → 404 e servidor segue vivo', async () => {
  const t = await setup();
  try {
    await fetch(t.base + '/api/movies');
    await fs.rm(t.videoPath);
    const res = await fetch(`${t.base}/media/${t.id}`);
    assert.equal(res.status, 404);
    assert.ok((await res.json()).error);
    assert.equal((await fetch(`${t.base}/media/naoexiste`)).status, 404);
    assert.equal((await fetch(t.base + '/api/movies')).status, 200);
  } finally { await t.close(); }
});

test('legendas sem path e cues de legenda da pasta', async () => {
  const t = await setup();
  try {
    const subs = await (await fetch(`${t.base}/api/movies/${t.id}/subtitles`)).json();
    const file = subs.find(s => s.id === 'file:Acao 2002.srt');
    assert.ok(file);
    assert.equal(file.suggested, true);
    assert.equal(file.path, undefined);
    const cues = await (await fetch(`${t.base}/api/movies/${t.id}/subtitles/${encodeURIComponent(file.id)}/cues`)).json();
    assert.deepEqual(cues, [{ start: 1, end: 2, text: 'Olá' }]);
    const bad = await fetch(`${t.base}/api/movies/${t.id}/subtitles/${encodeURIComponent('file:../segredo.txt')}/cues`);
    assert.equal(bad.status, 404);
    const badSub = await fetch(`${t.base}/api/movies/${t.id}/subtitles/${encodeURIComponent('file:Subs/../../segredo.srt')}/cues`);
    assert.equal(badSub.status, 404);
    assert.equal((await fetch(`${t.base}/api/movies/xyz/subtitles`)).status, 404);
  } finally { await t.close(); }
});

test('páginas estáticas e caminho fora do webRoot', async () => {
  const t = await setup();
  try {
    assert.equal(await (await fetch(t.base + '/tv')).text(), '<p>tv</p>');
    assert.equal(await (await fetch(t.base + '/')).text(), '<p>remote</p>');
    assert.match((await fetch(t.base + '/')).headers.get('content-type'), /text\/html/);
    assert.equal((await fetch(t.base + '/tv/..%2F..%2Fsegredo.txt')).status, 404);
    assert.equal((await fetch(t.base + '/%2e%2e/segredo.txt')).status, 404);
    assert.equal((await fetch(t.base + '/nao-existe.js')).status, 404);
  } finally { await t.close(); }
});

test('remote sem TV: state.tvConnected false', async () => {
  const t = await setup();
  try {
    const remote = await t.connect('remote');
    await waitFor(remote, m => m.type === 'state');
    remote.send(JSON.stringify({ type: 'command', command: { type: 'play', movieId: t.id, subtitleId: null, offset: 0, startAt: 0 } }));
    await waitFor(remote, m => m.type === 'state' && m.state.movieId === t.id);
    const s = lastState(remote);
    assert.equal(s.tvConnected, false);
    assert.equal(s.title, 'Ação');
  } finally { await t.close(); }
});

test('TV que conecta depois recebe load do filme pendente', async () => {
  const t = await setup();
  try {
    const remote = await t.connect('remote');
    remote.send(JSON.stringify({ type: 'command', command: { type: 'play', movieId: t.id, subtitleId: 'file:Acao 2002.srt', offset: 0, startAt: 42 } }));
    await waitFor(remote, m => m.type === 'state' && m.state.movieId === t.id);
    const tv = await t.connect('tv');
    const msg = await waitFor(tv, m => m.type === 'command');
    assert.deepEqual(msg.command, { type: 'load', movieId: t.id, subtitleId: 'file:Acao 2002.srt', offset: 0, startAt: 42 });
    await waitFor(remote, m => m.type === 'state' && m.state.tvConnected === true);
    remote.send(JSON.stringify({ type: 'command', command: { type: 'toggle' } }));
    assert.deepEqual((await waitFor(tv, m => m.type === 'command' && m.command.type === 'pause')).command, { type: 'pause' });
    tv.terminate();
    await waitFor(remote, m => m.type === 'state' && m.state.tvConnected === false && m.state.paused === true);
  } finally { await t.close(); }
});

test('status da TV atualiza o progresso', async () => {
  const t = await setup();
  try {
    const tv = await t.connect('tv');
    tv.send(JSON.stringify({ type: 'command', command: { type: 'play', movieId: t.id, subtitleId: 'file:Acao 2002.srt', startAt: 0 } }));
    await waitFor(tv, m => m.type === 'command' && m.command.type === 'load');
    tv.send(JSON.stringify({ type: 'status', movieId: t.id, position: 600, duration: 6000, paused: false }));
    await waitFor(tv, m => m.type === 'state' && m.state.position === 600);
    const movies = await (await fetch(t.base + '/api/movies')).json();
    assert.equal(movies[0].progress.position, 600);
    // status atrasado de outro filme é ignorado
    tv.send(JSON.stringify({ type: 'status', movieId: 'outro', position: 9, duration: 10, paused: true }));
    tv.send(JSON.stringify({ type: 'command', command: { type: 'setOffset', offset: 1 } }));
    await waitFor(tv, m => m.type === 'command' && m.command.type === 'offset');
    assert.equal(t.progress.get(t.id).offset, 1);
    assert.equal(t.progress.get(t.id).position, 600);
    assert.deepEqual(t.progress.get(t.id).offsets, { 'file:Acao 2002.srt': 1 });
  } finally { await t.close(); }
});

test('play usa o atraso gravado da legenda escolhida, não o que a página mandou', async () => {
  const t = await setup();
  try {
    t.progress.update(t.id, { position: 0, duration: 0, subtitleId: 'file:Acao 2002.srt', offset: -4, offsets: { 'file:Acao 2002.srt': -4 } });
    const tv = await t.connect('tv');
    tv.send(JSON.stringify({ type: 'command', command: { type: 'play', movieId: t.id, subtitleId: 'file:Acao 2002.srt', offset: 9, startAt: 0 } }));
    assert.equal((await waitFor(tv, m => m.type === 'command' && m.command.type === 'load')).command.offset, -4);
    tv.send(JSON.stringify({ type: 'command', command: { type: 'stop', movieId: t.id } }));
    await waitFor(tv, m => m.type === 'command' && m.command.type === 'stop');
    tv.send(JSON.stringify({ type: 'command', command: { type: 'play', movieId: t.id, subtitleId: null, offset: 9, startAt: 0 } }));
    assert.equal((await waitFor(tv, m => m.type === 'command' && m.command.type === 'load' && m.command.subtitleId === null)).command.offset, 0);
  } finally { await t.close(); }
});

test('mensagem inválida não derruba', async () => {
  const t = await setup();
  try {
    const remote = await t.connect('remote');
    remote.send('não é json');
    remote.send(JSON.stringify({ type: 'command' }));
    remote.send(JSON.stringify({ type: 'status', position: 5 })); // remote não manda status
    assert.equal((await fetch(t.base + '/api/movies')).status, 200);
  } finally { await t.close(); }
});

test('upgrade com URL inválida não derruba o servidor', async () => {
  const t = await setup();
  try {
    const net = await import('node:net');
    await new Promise(resolve => {
      const s = net.connect(t.app.server.address().port, '127.0.0.1', () => {
        s.write('GET //[ HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
      });
      s.on('close', resolve);
      s.on('error', resolve);
      setTimeout(() => { s.destroy(); resolve(); }, 500);
    });
    assert.equal((await fetch(t.base + '/api/movies')).status, 200);
  } finally { await t.close(); }
});

test('servidor reiniciado adota o filme que a TV já está tocando', async () => {
  const t = await setup();
  try {
    t.progress.update(t.id, { position: 0, duration: 0, subtitleId: 'emb:2', offset: -4, offsets: { 'emb:2': -4, 'file:Acao 2002.srt': 3 } });
    const remote = await t.connect('remote');
    const ws = new WebSocket(t.base.replace('http', 'ws') + '/ws');
    ws.messages = [];
    ws.on('message', d => ws.messages.push(JSON.parse(d)));
    await new Promise(r => ws.once('open', r));
    ws.send(JSON.stringify({ type: 'hello', role: 'tv',
      current: { movieId: t.id, position: 700, duration: 6000, paused: false, subtitleId: 'file:Acao 2002.srt', offset: 1 } }));
    const s = (await waitFor(remote, m => m.type === 'state' && m.state.movieId === t.id)).state;
    assert.equal(s.position, 700);
    assert.equal(s.paused, false);
    assert.equal(s.offset, 1);
    assert.deepEqual(s.offsets, { 'emb:2': -4, 'file:Acao 2002.srt': 1 }); // os gravados, com o da TV na legenda dela
    assert.equal(s.title, 'Ação');
    const load = await waitFor(ws, m => m.type === 'command');
    assert.equal(load.command.startAt, 700);
    ws.terminate();
  } finally { await t.close(); }
});

test('TV que reconecta no mesmo filme impõe a posição dela', async () => {
  const t = await setup();
  try {
    const tv1 = await t.connect('tv');
    tv1.send(JSON.stringify({ type: 'command', command: { type: 'play', movieId: t.id, startAt: 100 } }));
    await waitFor(tv1, m => m.type === 'command' && m.command.type === 'load');
    tv1.terminate();
    const ws = new WebSocket(t.base.replace('http', 'ws') + '/ws');
    ws.messages = [];
    ws.on('message', d => ws.messages.push(JSON.parse(d)));
    await new Promise(r => ws.once('open', r));
    ws.send(JSON.stringify({ type: 'hello', role: 'tv',
      current: { movieId: t.id, position: 130, duration: 6000, paused: false, subtitleId: null, offset: 0 } }));
    const load = await waitFor(ws, m => m.type === 'command');
    assert.equal(load.command.startAt, 130);
    assert.equal((await waitFor(ws, m => m.type === 'state' && m.state.tvConnected)).state.paused, false);
    ws.terminate();
  } finally { await t.close(); }
});

test('play de filme desconhecido é ignorado', async () => {
  const t = await setup();
  try {
    const remote = await t.connect('remote');
    remote.send(JSON.stringify({ type: 'command', command: { type: 'play', movieId: '__proto__', title: 'x' } }));
    remote.send(JSON.stringify({ type: 'command', command: { type: 'play', movieId: t.id, title: 'Outro nome' } }));
    const s = (await waitFor(remote, m => m.type === 'state' && m.state.movieId)).state;
    assert.equal(s.movieId, t.id);
    assert.equal(s.title, 'Ação');
  } finally { await t.close(); }
});

// PosterService de mentira: capa pronta para todo filme, guarda o que entrou na fila.
async function fakePosters(dir) {
  const postersDir = path.join(dir, 'capas');
  await fs.mkdir(postersDir);
  await fs.writeFile(path.join(postersDir, '0123456789abcdef.jpg'), 'JPEG');
  await fs.writeFile(path.join(postersDir, '0123456789abcdef.png'), 'PNG');
  return {
    postersDir,
    queued: [],
    onChange: () => {},
    enqueue(movies) { this.queued.push(...movies.map(m => m.title)); },
    info: () => ({ duration: 5940, poster: '0123456789abcdef.jpg' }),
  };
}

test('sem serviço de capas: ano, duração e capa vazios', async () => {
  const t = await setup();
  try {
    const [m] = await (await fetch(t.base + '/api/movies')).json();
    assert.equal(m.year, 2002);
    assert.equal(m.duration, null);
    assert.equal(m.poster, null);
  } finally { await t.close(); }
});

test('lista traz ano, duração e capa, e põe os filmes na fila', async () => {
  const t = await setup({ posters: fakePosters });
  try {
    const [m] = await (await fetch(t.base + '/api/movies')).json();
    assert.equal(m.title, 'Ação');
    assert.equal(m.year, 2002);
    assert.equal(m.duration, 5940);
    assert.equal(m.poster, '/posters/0123456789abcdef.jpg');
    assert.ok(t.posters.queued.includes('Ação'));
  } finally { await t.close(); }
});

test('serve a capa com cache longo e recusa outros nomes', async () => {
  const t = await setup({ posters: fakePosters });
  try {
    const ok = await fetch(t.base + '/posters/0123456789abcdef.jpg');
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('content-type'), 'image/jpeg');
    assert.match(ok.headers.get('cache-control'), /max-age=2592000/);
    assert.equal(await ok.text(), 'JPEG');
    for (const bad of ['/posters/0123456789abcdef.png', '/posters/abc.jpg', '/posters/..%2Fsegredo.txt',
      '/posters/../segredo.txt', '/posters/ffffffffffffffff.jpg', '/posters/']) {
      assert.equal((await fetch(t.base + bad)).status, 404, bad);
    }
  } finally { await t.close(); }
});

test('sem serviço de capas, /posters/ dá 404', async () => {
  const t = await setup();
  try {
    assert.equal((await fetch(t.base + '/posters/0123456789abcdef.jpg')).status, 404);
  } finally { await t.close(); }
});

test('capas novas viram um único aviso de lista atualizada', async () => {
  const t = await setup({ posters: fakePosters });
  try {
    const ws = await t.connect('remote');
    await waitFor(ws, m => m.type === 'state');
    t.posters.onChange();
    t.posters.onChange();
    t.posters.onChange();
    await waitFor(ws, m => m.type === 'library', 3000);
    await new Promise(r => setTimeout(r, 1300));
    assert.equal(ws.messages.filter(m => m.type === 'library').length, 1);
  } finally { await t.close(); }
});

test('fontes têm cache longo', async () => {
  const t = await setup();
  try {
    await fs.mkdir(path.join(t.dir, 'web', 'shared', 'fonts'), { recursive: true });
    await fs.writeFile(path.join(t.dir, 'web', 'shared', 'fonts', 'f.woff2'), 'F');
    const res = await fetch(t.base + '/shared/fonts/f.woff2');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'font/woff2');
    assert.match(res.headers.get('cache-control'), /max-age=31536000/);
  } finally { await t.close(); }
});

test('diagnóstico da TV: /api/diag anota a mensagem no log (cortada em 500 caracteres)', async () => {
  const t = await setup();
  const logged = [];
  const orig = console.log;
  console.log = (...a) => logged.push(a.join(' '));
  try {
    const res = await fetch(t.base + '/api/diag?m=' + encodeURIComponent('tecla ↓ 403' + 'x'.repeat(600)));
    assert.equal(res.status, 204);
    const line = logged.find(l => l.startsWith('Diagnóstico da TV:'));
    assert.ok(line, 'não anotou: ' + JSON.stringify(logged));
    assert.ok(line.includes('tecla ↓ 403'));
    assert.ok(line.length < 540);
  } finally {
    console.log = orig;
    await t.close();
  }
});

test('TV antiga: serve tv.legacy.js e legacy.css da memória', async () => {
  const t = await setup({ legacy: { js: 'J', css: 'C' } });
  try {
    const js = await fetch(t.base + '/tv/tv.legacy.js');
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
    assert.equal(await js.text(), 'J');
    const css = await fetch(t.base + '/tv/legacy.css');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type'), /text\/css/);
    assert.equal(await css.text(), 'C');
  } finally {
    await t.close();
  }
});

test('TV antiga: sem versão gerada, 404', async () => {
  const t = await setup();
  try {
    assert.equal((await fetch(t.base + '/tv/tv.legacy.js')).status, 404);
    assert.equal((await fetch(t.base + '/tv/legacy.css')).status, 404);
  } finally {
    await t.close();
  }
});
