import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLegacyCss } from '../src/server/legacy.js';

const webRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'web');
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
