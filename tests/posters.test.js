import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MetadataStore, PosterService, metaKey } from '../src/server/posters.js';

const KEY = 'chave-secreta-123';

const json = (obj, status = 200) => ({ ok: status === 200, status, json: async () => obj });
const image = () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('JPEG').buffer });

/** fetch falso: `route(url)` devolve a resposta (ou um Error para rejeitar). */
function fakeFetch(route) {
  const calls = [];
  const f = async (input, opts) => {
    const url = new URL(input);
    calls.push({ url, opts });
    const r = route(url);
    if (r instanceof Error) throw r;
    return r;
  };
  f.calls = calls;
  f.count = p => calls.filter(c => c.url.pathname.includes(p)).length;
  return f;
}

/** TMDB de mentira: busca acha o id 10 (filme coreano), e os detalhes no idioma original trazem a capa principal. */
function happyRoutes({ findWithYear = true, findAny = true, original = 'ko', mainPoster = '/principal-coreano.jpg' } = {}) {
  return url => {
    if (url.pathname === '/3/search/movie') {
      const found = url.searchParams.has('year') ? findWithYear : findAny;
      return json({ results: found ? [{ id: 10, poster_path: '/traduzido-pt.jpg', original_language: original }] : [] });
    }
    if (url.pathname === '/3/movie/10') {
      assert.equal(url.searchParams.get('language'), original);
      return json({ id: 10, poster_path: mainPoster });
    }
    if (url.hostname === 'image.tmdb.org') return image();
    return json({}, 404);
  };
}

async function setup(opts = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'posters-'));
  const store = await MetadataStore.open(path.join(dir, 'metadata.json'));
  const postersDir = path.join(dir, 'posters');
  const logs = [];
  const resized = [];
  let changes = 0;
  let now = 1_000_000;
  const service = new PosterService({
    store, postersDir, tmdbKey: KEY, pauseMs: 0,
    fetch: opts.fetch, probe: async () => 5940,
    resize: opts.resize ?? (async (buf, dest) => { resized.push(dest); await fs.writeFile(dest, Buffer.from(buf)); }),
    onChange: () => { changes++; },
    log: (...a) => logs.push(a.join(' ')),
    now: () => now,
    ...opts.extra,
  });
  return { dir, store, postersDir, service, logs, resized, changes: () => changes, advance: ms => { now += ms; } };
}

const movie = (title, year = 2026, p = '/filmes/' + title + '.mp4') => ({ id: title, title, year, path: p });

test('metaKey: 16 hex, estável e sem diferenciar maiúsculas', () => {
  assert.match(metaKey('The Invite', 2026), /^[0-9a-f]{16}$/);
  assert.equal(metaKey('The Invite', 2026), metaKey('the invite', 2026));
  assert.notEqual(metaKey('The Invite', 2026), metaKey('The Invite', null));
});

test('sem chave: não usa a rede e grava só a duração', async () => {
  const f = fakeFetch(() => { throw new Error('não deveria chamar'); });
  const t = await setup({ fetch: f, extra: { tmdbKey: null } });
  const m = movie('The Invite');
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(f.calls.length, 0);
  assert.deepEqual(t.service.info(m), { duration: 5940, poster: null });
  assert.equal(t.store.get(metaKey('The Invite', 2026)).status, 'sem-chave');
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(f.calls.length, 0, 'sem chave continua sem buscar');
});

test('chave configurada depois: busca os filmes vistos sem chave', async () => {
  const f = fakeFetch(happyRoutes());
  const t = await setup({ fetch: f, extra: { tmdbKey: null } });
  const m = movie('X');
  t.service.enqueue([m]);
  await t.service.idle();
  const comChave = new PosterService({ store: t.store, postersDir: t.postersDir, tmdbKey: KEY, pauseMs: 0, fetch: f,
    probe: async () => 5940, resize: async (buf, dest) => fs.writeFile(dest, Buffer.from(buf)) });
  comChave.enqueue([m]);
  await comChave.idle();
  assert.equal(t.store.get(metaKey('X', 2026)).status, 'ok');
  assert.ok(comChave.info(m).poster);
});

test('caminho feliz: usa a capa principal (idioma original) e reduz a imagem', async () => {
  const f = fakeFetch(happyRoutes());
  const t = await setup({ fetch: f });
  const m = movie('The Invite');
  t.service.enqueue([m]);
  await t.service.idle();
  const search = f.calls.find(c => c.url.pathname === '/3/search/movie').url;
  assert.equal(search.searchParams.get('query'), 'The Invite');
  assert.equal(search.searchParams.get('year'), '2026');
  assert.equal(search.searchParams.get('language'), 'pt-BR');
  assert.equal(search.searchParams.get('api_key'), KEY);
  const img = f.calls.find(c => c.url.hostname === 'image.tmdb.org').url;
  assert.equal(img.pathname, '/t/p/w342/principal-coreano.jpg');
  const info = t.service.info(m);
  assert.equal(info.duration, 5940);
  assert.match(info.poster, /^[0-9a-f]{16}\.jpg$/);
  assert.equal(await fs.readFile(path.join(t.postersDir, info.poster), 'utf8'), 'JPEG');
  assert.equal(t.store.get(metaKey('The Invite', 2026)).tmdbId, 10);
  assert.equal(t.changes(), 1);
});

test('sem capa no idioma original, usa a da busca', async () => {
  const f = fakeFetch(happyRoutes({ mainPoster: null }));
  const t = await setup({ fetch: f });
  t.service.enqueue([movie('X')]);
  await t.service.idle();
  assert.equal(f.calls.find(c => c.url.hostname === 'image.tmdb.org').url.pathname, '/t/p/w342/traduzido-pt.jpg');
});

test('capas feitas pela regra antiga são refeitas', async () => {
  const f = fakeFetch(happyRoutes());
  const t = await setup({ fetch: f });
  const m = movie('X');
  await fs.mkdir(t.postersDir, { recursive: true });
  await fs.writeFile(path.join(t.postersDir, '0123456789abcdef.jpg'), 'antiga');
  t.store.set(metaKey('X', 2026), { status: 'ok', duration: 5940, tmdbId: 10, poster: '0123456789abcdef.jpg', at: 1 });
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(f.count('/search/movie'), 1);
  assert.notEqual(t.service.info(m).poster, '0123456789abcdef.jpg');
  assert.deepEqual(await fs.readdir(t.postersDir), [t.service.info(m).poster], 'apaga a capa antiga');
});

test('token v4 (longo) vai no cabeçalho, não na URL', async () => {
  const token = 'e'.repeat(120);
  const f = fakeFetch(happyRoutes());
  const t = await setup({ fetch: f, extra: { tmdbKey: token } });
  t.service.enqueue([movie('X')]);
  await t.service.idle();
  const call = f.calls.find(c => c.url.pathname === '/3/search/movie');
  assert.equal(call.url.searchParams.has('api_key'), false);
  assert.equal(call.opts.headers.Authorization, 'Bearer ' + token);
});

test('sem resultado com o ano, tenta sem o ano', async () => {
  const f = fakeFetch(happyRoutes({ findWithYear: false }));
  const t = await setup({ fetch: f });
  const m = movie('X');
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(f.count('/search/movie'), 2);
  assert.ok(t.service.info(m).poster);
});

test('sem ano no nome busca uma vez só, sem o parâmetro year', async () => {
  const f = fakeFetch(happyRoutes());
  const t = await setup({ fetch: f });
  t.service.enqueue([movie('Filme Caseiro', null)]);
  await t.service.idle();
  assert.equal(f.count('/search/movie'), 1);
  assert.equal(f.calls[0].url.searchParams.has('year'), false);
});

test('nenhum resultado: nao-achado e não busca de novo', async () => {
  const f = fakeFetch(happyRoutes({ findWithYear: false, findAny: false }));
  const t = await setup({ fetch: f });
  const m = movie('Inexistente');
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(t.store.get(metaKey('Inexistente', 2026)).status, 'nao-achado');
  assert.deepEqual(t.service.info(m), { duration: 5940, poster: null });
  const before = f.calls.length;
  t.advance(24 * 3600 * 1000);
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(f.calls.length, before);
});

test('rede fora: erro, espera 10 minutos e tenta de novo', async () => {
  let online = false;
  const routes = happyRoutes();
  const f = fakeFetch(url => (online ? routes(url) : new TypeError('fetch failed')));
  const t = await setup({ fetch: f });
  const m = movie('X');
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(t.store.get(metaKey('X', 2026)).status, 'erro');
  assert.equal(t.service.info(m).duration, 5940);
  online = true;
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(t.store.get(metaKey('X', 2026)).status, 'erro', 'cedo demais para tentar de novo');
  t.advance(10 * 60 * 1000 + 1);
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(t.store.get(metaKey('X', 2026)).status, 'ok');
});

test('HTTP 401: erro, e o registro não mostra a chave', async () => {
  const f = fakeFetch(() => json({ status_message: 'Invalid API key' }, 401));
  const t = await setup({ fetch: f });
  t.service.enqueue([movie('X')]);
  await t.service.idle();
  assert.equal(t.store.get(metaKey('X', 2026)).status, 'erro');
  assert.ok(t.logs.length > 0);
  assert.ok(t.logs.every(l => !l.includes(KEY)));
});

test('ffmpeg falhando: erro', async () => {
  const f = fakeFetch(happyRoutes());
  const t = await setup({ fetch: f, resize: async () => { throw new Error('ffmpeg saiu com código 1'); } });
  t.service.enqueue([movie('X')]);
  await t.service.idle();
  assert.equal(t.store.get(metaKey('X', 2026)).status, 'erro');
});

test('cópias do mesmo filme e enqueue repetido buscam uma vez só', async () => {
  const f = fakeFetch(happyRoutes());
  const t = await setup({ fetch: f });
  const a = movie('X', 2026, '/pendrive/X.mp4');
  const b = movie('X', 2026, '/notebook/X.mkv');
  t.service.enqueue([a, b]);
  t.service.enqueue([a]);
  await t.service.idle();
  assert.equal(f.count('/search/movie'), 1);
  assert.equal(t.service.info(b).poster, t.service.info(a).poster);
});

test('capa apagada do disco é baixada de novo', async () => {
  const f = fakeFetch(happyRoutes());
  const t = await setup({ fetch: f });
  const m = movie('X');
  t.service.enqueue([m]);
  await t.service.idle();
  await fs.rm(path.join(t.postersDir, t.service.info(m).poster));
  assert.equal(t.service.info(m).poster, null);
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(f.count('/search/movie'), 2);
  assert.ok(t.service.info(m).poster);
});

test('metadados sobrevivem a reabrir o arquivo', async () => {
  const f = fakeFetch(happyRoutes());
  const t = await setup({ fetch: f });
  t.service.enqueue([movie('X')]);
  await t.service.idle();
  await t.store.flush();
  const again = await MetadataStore.open(path.join(t.dir, 'metadata.json'));
  assert.equal(again.get(metaKey('X', 2026)).status, 'ok');
});

test('resizeWithFfmpeg reduz para 300 px de largura', async t => {
  const { execFileSync } = await import('node:child_process');
  try { execFileSync('ffmpeg', ['-version']); } catch { return t.skip('ffmpeg ausente'); }
  const { resizeWithFfmpeg } = await import('../src/server/posters.js');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'resize-'));
  const big = path.join(dir, 'grande.jpg');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=600x900', '-frames:v', '1', big]);
  const dest = path.join(dir, 'abc.jpg');
  await resizeWithFfmpeg(await fs.readFile(big), dest);
  const size = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', dest]).toString().trim();
  assert.equal(size, '300,450');
  assert.deepEqual((await fs.readdir(dir)).sort(), ['abc.jpg', 'grande.jpg']);
  await assert.rejects(resizeWithFfmpeg(Buffer.from('não é imagem'), path.join(dir, 'ruim.jpg')));
  assert.deepEqual((await fs.readdir(dir)).sort(), ['abc.jpg', 'grande.jpg'], 'sem sobra de arquivo temporário');
});

test('sem chave também avisa as telas (a duração chegou)', async () => {
  const t = await setup({ fetch: fakeFetch(() => { throw new Error('não deveria chamar'); }), extra: { tmdbKey: null } });
  t.service.enqueue([movie('X')]);
  await t.service.idle();
  assert.equal(t.changes(), 1);
});

test('falha ao refazer uma capa antiga mantém a antiga e espera para tentar de novo', async () => {
  const f = fakeFetch(() => { throw new Error('sem internet'); });
  const t = await setup({ fetch: f });
  const m = movie('X');
  await fs.mkdir(t.postersDir, { recursive: true });
  await fs.writeFile(path.join(t.postersDir, '0123456789abcdef.jpg'), 'antiga');
  t.store.set(metaKey('X', 2026), { status: 'ok', duration: 5940, tmdbId: 10, poster: '0123456789abcdef.jpg', at: 1 });
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(t.service.info(m).poster, '0123456789abcdef.jpg');
  const calls = f.calls.length;
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(f.calls.length, calls, 'não tenta de novo logo em seguida');
  t.advance(11 * 60 * 1000);
  t.service.enqueue([m]);
  await t.service.idle();
  assert.ok(f.calls.length > calls, 'tenta de novo depois de 10 minutos');
});

test('detalhes do idioma original falham: usa a capa da busca', async () => {
  const routes = happyRoutes();
  const f = fakeFetch(url => url.pathname === '/3/movie/10' ? json({}, 500) : routes(url));
  const t = await setup({ fetch: f });
  const m = movie('X');
  t.service.enqueue([m]);
  await t.service.idle();
  assert.equal(f.calls.find(c => c.url.hostname === 'image.tmdb.org').url.pathname, '/t/p/w342/traduzido-pt.jpg');
  assert.ok(t.service.info(m).poster);
});
