import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import vm from 'node:vm';
import * as esbuild from 'esbuild';
import ts from 'typescript';
import { buildLegacyCss, buildLegacyJs, prepareLegacy } from '../src/server/legacy.js';

const webRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'web');
/** webRoot temporário com tv/tv.js, shared/a.js e os polyfills de verdade. */
function fakeWeb(tvJs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-'));
  fs.mkdirSync(path.join(dir, 'tv'));
  fs.mkdirSync(path.join(dir, 'shared'));
  fs.writeFileSync(path.join(dir, 'tv', 'tv.js'), tvJs);
  fs.writeFileSync(path.join(dir, 'shared', 'a.js'), 'export const x = 2;\n');
  fs.copyFileSync(path.join(webRoot, 'tv', 'legacy-polyfills.js'), path.join(dir, 'tv', 'legacy-polyfills.js'));
  return dir;
}
// `async function`, `async (` ou `async x =>`; o auxiliar `__async` do esbuild não conta.
const ASYNC_FN = /(^|[^\w$])async\s*(function\b|\(|[\w$]+\s*=>)/m;
const read = rel => fs.readFileSync(path.join(webRoot, rel), 'utf8');

test('buildLegacyCss troca var() pelos valores do :root', () => {
  const css = buildLegacyCss(':root { --bg: #23282e; --u: 1vh; }', '.a { color: var(--bg); gap: calc(2 * var(--u)); }', '');
  assert.ok(css.includes('color: #23282e'));
  assert.ok(css.includes('gap: 0.2rem'));
  assert.ok(!css.includes('var('));
});

test('buildLegacyCss resolve variável que usa outra', () => {
  const css = buildLegacyCss(':root { --a: var(--b); --b: red; }', '.x{color:var(--a)}', '');
  assert.ok(css.includes('color:red'));
});

test('buildLegacyCss falha com variável sem valor', () => {
  assert.throws(() => buildLegacyCss(':root { --a: 1px; }', '.x{color:var(--nada)}', ''), /--nada/);
});

test('buildLegacyCss troca :focus-visible por :focus', () => {
  const css = buildLegacyCss(':root {}', '.p:hover, .p:focus-visible { color: red; }', '');
  assert.ok(css.includes('.p:hover, .p:focus {'));
  assert.ok(!css.includes('focus-visible'));
});

test('buildLegacyCss troca inset: 0 e preserva box-shadow inset', () => {
  const css = buildLegacyCss(':root {}', '#m { position: fixed; inset: 0; }\n.b { box-shadow: inset 0 0 0 .3vh red; }', '');
  assert.ok(css.includes('top: 0; right: 0; bottom: 0; left: 0;'));
  assert.ok(css.includes('box-shadow: inset 0 0 0 0.03rem red;'));
});

test('buildLegacyCss junta na ordem tema, tv, extra', () => {
  const css = buildLegacyCss(':root {} /*T*/', '/*V*/', '/*E*/');
  assert.ok(css.indexOf('/*T*/') < css.indexOf('/*V*/'));
  assert.ok(css.indexOf('/*V*/') < css.indexOf('/*E*/'));
});

test('os CSS de verdade convertem sem sobrar var()', () => {
  const css = buildLegacyCss(read('shared/theme.css'), read('tv/tv.css'), read('tv/legacy-extra.css'));
  assert.ok(!css.includes('var('));
  assert.ok(!css.includes('focus-visible'));
});

test('buildLegacyJs junta tv.js com os imports de /shared', async () => {
  const dir = fakeWeb("import { x } from '/shared/a.js'; const o = {...{a:1}}; async function f(){ await 1; return o?.a ?? x; } f();\n");
  const js = await buildLegacyJs(dir);
  for (const bad of ['import ', 'export ', 'await ', '?.', '??', '...{']) assert.ok(!js.includes(bad), 'sobrou ' + bad);
  assert.ok(!ASYNC_FN.test(js), 'sobrou função async');
  assert.ok(js.startsWith(fs.readFileSync(path.join(dir, 'tv', 'legacy-polyfills.js'), 'utf8').trim().slice(0, 40)));
});

test('buildLegacyJs roda: o resultado executa em node:vm', async () => {
  const dir = fakeWeb("import { x } from '/shared/a.js'; globalThis.saida = x + 1;\n");
  const ctx = { String, NodeList: function () {} };
  ctx.globalThis = ctx;
  vm.runInNewContext(await buildLegacyJs(dir), ctx);
  assert.equal(ctx.saida, 3);
});

test('buildLegacyJs falha em sintaxe que não converte para chrome49', async () => {
  const dir = fakeWeb('await Promise.resolve(1);\n'); // await solto não cabe num IIFE
  await assert.rejects(buildLegacyJs(dir));
});

test('buildLegacyJs falha com aviso do esbuild (algo que pode quebrar na TV antiga)', async () => {
  const dir = fakeWeb('const big = 10n; console.log(big);\n'); // BigInt: o esbuild só avisa
  await assert.rejects(buildLegacyJs(dir), /Big integer/);
});

test('o tv.js de verdade converte', async () => {
  const js = await buildLegacyJs(webRoot);
  assert.ok(!ASYNC_FN.test(js), 'sobrou função async');
  assert.ok(!js.includes('?.'));
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-cache-'));

test('prepareLegacy gera e guarda no cacheDir', async () => {
  const cacheDir = path.join(tmp(), 'legacy');
  const r = await prepareLegacy({ webRoot, cacheDir });
  assert.ok(r.js.length > 1000 && r.css.length > 1000);
  for (const f of ['tv.legacy.js', 'legacy.css', 'hash.txt']) assert.ok(fs.existsSync(path.join(cacheDir, f)), f);
});

test('prepareLegacy reaproveita o cache quando nada mudou', async () => {
  const cacheDir = tmp();
  await prepareLegacy({ webRoot, cacheDir });
  fs.appendFileSync(path.join(cacheDir, 'legacy.css'), '/*marca*/');
  const r = await prepareLegacy({ webRoot, cacheDir });
  assert.ok(r.css.includes('/*marca*/'));
});

test('prepareLegacy gera de novo quando a origem muda', async () => {
  const copy = tmp();
  fs.cpSync(webRoot, copy, { recursive: true });
  const cacheDir = tmp();
  await prepareLegacy({ webRoot: copy, cacheDir });
  fs.appendFileSync(path.join(copy, 'tv', 'legacy-extra.css'), '\n.mudou { color: red; }\n');
  const r = await prepareLegacy({ webRoot: copy, cacheDir });
  assert.ok(r.css.includes('.mudou'));
});

test('prepareLegacy devolve null quando falha', async () => {
  const dir = fakeWeb('await Promise.resolve(1);\n');
  const orig = console.error;
  console.error = () => {};
  try {
    assert.equal(await prepareLegacy({ webRoot: dir, cacheDir: tmp() }), null);
  } finally {
    console.error = orig;
  }
});

test('a página da TV carrega as duas versões', () => {
  const html = read('tv/index.html');
  assert.ok(html.includes('<script type="module" src="/tv/tv.js"></script>'));
  assert.ok(html.includes('<script nomodule src="/tv/tv.legacy.js"></script>'));
  const legacyLink = html.indexOf("'noModule' in");
  assert.ok(legacyLink > 0, 'sem o teste de noModule');
  assert.ok(html.indexOf('/tv/legacy.css', legacyLink) > 0);
  assert.ok(html.indexOf('href="/tv/tv.css"') < legacyLink);
});

test('prepareLegacy gera de novo quando o próprio conversor muda', async () => {
  const cacheDir = tmp();
  const converterFile = path.join(tmp(), 'legacy.js');
  fs.writeFileSync(converterFile, '// versão 1\n');
  await prepareLegacy({ webRoot, cacheDir, converterFile });
  fs.appendFileSync(path.join(cacheDir, 'legacy.css'), '/*velho*/');
  fs.writeFileSync(converterFile, '// versão 2\n');
  const r = await prepareLegacy({ webRoot, cacheDir, converterFile });
  assert.ok(!r.css.includes('/*velho*/'));
});

// ---------- Chrome 25 (TV Samsung de 2013) ----------

test('buildLegacyCss escreve também as formas do Chrome 25', () => {
  const css = buildLegacyCss(':root {}', '.a { display: flex; align-items: center; width: calc(20% - 2vh); background: linear-gradient(180deg, red, blue); }', '');
  for (const want of ['html { font-size: 10vh; }', 'display: -webkit-flex; display: flex', '-webkit-align-items: center; align-items: center',
    'width: -webkit-calc(20% - 0.2rem); width: calc(20% - 0.2rem)', '-webkit-linear-gradient(top, red, blue); background: linear-gradient(180deg']) {
    assert.ok(css.includes(want), 'falta ' + want);
  }
});

test('o CSS de verdade só usa vh no tamanho da letra do html', () => {
  const css = buildLegacyCss(read('shared/theme.css'), read('tv/tv.css'), read('tv/legacy-extra.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal((css.match(/[\d.]vh/g) || []).length, 1);
});

test('o tv.js de verdade sai em ES5', async () => {
  const js = await buildLegacyJs(webRoot);
  // O esbuild recusa let, const, class, desestruturação e geradores quando o alvo é ES5.
  await esbuild.transform(js, { target: 'es5' });
  const ast = ts.createSourceFile('x.js', js, ts.ScriptTarget.ES2020, true);
  const modern = [];
  (function walk(n) {
    if (ts.isArrowFunction(n) || ts.isTemplateExpression(n) || ts.isNoSubstitutionTemplateLiteral(n) ||
      ts.isShorthandPropertyAssignment(n) || ts.isMethodDeclaration(n) || ts.isForOfStatement(n) || ts.isSpreadElement(n)) modern.push(n.getText().slice(0, 60));
    ts.forEachChild(n, walk);
  })(ast);
  assert.deepEqual(modern, []);
});

/** Roda os complementos num navegador de mentira sem Promise nem fetch. */
function oldWindow(xhr) {
  const window = {};
  const ctx = vm.createContext({ window, setTimeout, XMLHttpRequest: xhr, JSON });
  vm.runInContext('delete globalThis.Promise;', ctx);
  vm.runInContext(read('tv/legacy-polyfills.js').replace('window.Promise = P;', 'window.Promise = P; globalThis.Promise = P;'), ctx);
  return window;
}

test('Promise dos complementos: encadeia, rejeita e espera outra promessa', async () => {
  const { Promise: P } = oldWindow();
  const run = p => new Promise((ok, no) => p.then(ok, no));
  assert.equal(await run(P.resolve(1).then(v => P.resolve(v + 1)).then(v => v * 10)), 20);
  assert.equal(await run(P.reject(new Error('x')).then(() => 'não').catch(e => e.message)), 'x');
  assert.equal(await run(new P(() => { throw new Error('y'); }).catch(e => e.message)), 'y');
  await assert.rejects(run(P.resolve(1).then(() => { throw new Error('z'); })), /z/);
});

test('fetch dos complementos: json, status, cabeçalhos e erro', async () => {
  let opened;
  class Xhr {
    open(method, url) { opened = [method, url]; this.url = url; }
    getResponseHeader(n) { return n === 'X-A' ? '1' : null; }
    send() {
      setTimeout(() => {
        if (this.url === '/caiu') return this.onerror();
        this.status = this.url === '/nada' ? 404 : 200;
        this.responseText = '[1,2]';
        this.onload();
      }, 0);
    }
  }
  const w = oldWindow(Xhr);
  const run = p => new Promise((ok, no) => p.then(ok, no));
  const res = await run(w.fetch('/api', { method: 'POST' }));
  assert.deepEqual(opened, ['POST', '/api']);
  assert.equal(res.ok, true);
  assert.equal(res.headers.get('X-A'), '1');
  assert.equal(JSON.stringify(await run(res.json())), '[1,2]');
  assert.equal((await run(w.fetch('/nada'))).ok, false);
  await assert.rejects(run(w.fetch('/caiu')));
});

test('complementos: Number.isFinite, e promessa sem tratamento vai para window.onerror', async () => {
  const ctx = vm.createContext({ window: {}, setTimeout });
  vm.runInContext('delete globalThis.Promise; delete Number.isFinite;', ctx);
  vm.runInContext(read('tv/legacy-polyfills.js'), ctx);
  assert.equal(vm.runInContext('Number.isFinite(1) && !Number.isFinite("1") && !Number.isFinite(1 / 0)', ctx), true);
  const seen = [];
  ctx.window.onerror = m => seen.push(m);
  ctx.window.Promise.reject('solta');
  ctx.window.Promise.reject('tratada').catch(() => {});
  await new Promise(r => setTimeout(r, 20));
  assert.equal(seen.length, 1);
  assert.match(seen[0], /solta/);
});
