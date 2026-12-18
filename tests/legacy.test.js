import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import vm from 'node:vm';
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
  assert.ok(css.includes('calc(2 * 1vh)'));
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
  assert.ok(css.includes('box-shadow: inset 0 0 0 .3vh red;'));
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
