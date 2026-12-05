import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { esc, formatDuration, watchedRatio, posterHtml, cardHtml, lastWatchedIndex } from '../src/web/shared/grid.js';
import { formatDuration as serverFormat } from '../src/server/names.js';

test('esc protege nomes com caracteres de HTML', () => {
  assert.equal(esc(`Tom & Jerry <"O'Filme">`), 'Tom &amp; Jerry &lt;&quot;O&#39;Filme&quot;&gt;');
});

test('formatDuration igual à do servidor', () => {
  for (const s of [5940, 2880, 3600, 59, 0, null, NaN, 7199]) assert.equal(formatDuration(s), serverFormat(s), String(s));
});

test('watchedRatio usa a duração do progresso ou do filme', () => {
  assert.equal(watchedRatio({ progress: null }), 0);
  assert.equal(watchedRatio({ progress: { position: 0, duration: 100 } }), 0);
  assert.equal(watchedRatio({ progress: { position: 30, duration: 120 } }), 0.25);
  assert.equal(watchedRatio({ duration: 200, progress: { position: 50, duration: 0 } }), 0.25);
  assert.equal(watchedRatio({ duration: null, progress: { position: 50, duration: 0 } }), 0);
});

test('capa desenhada quando não há poster, com o nome escapado', () => {
  const html = posterHtml({ title: 'A <b>', year: 2001, poster: null, progress: null });
  assert.match(html, /class="drawn"/);
  assert.match(html, /A &lt;b&gt;/);
  assert.match(html, /<em>2001<\/em>/);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /class="bar"/);
});

test('capa real com carregamento preguiçoso e barra de progresso', () => {
  const html = posterHtml({ title: 'X', year: null, poster: '/posters/0123456789abcdef.jpg', duration: 1000,
    progress: { position: 500, duration: 1000 } });
  assert.match(html, /<img src="\/posters\/0123456789abcdef.jpg"[^>]*loading="lazy"/);
  assert.match(html, /class="bar"><i style="width:50%"/);
});

test('card traz índice, nome, ano e duração', () => {
  const html = cardHtml({ title: 'The Invite', year: 2026, duration: 6427, poster: null, progress: null }, 3);
  assert.match(html, /data-i="3"/);
  assert.match(html, /class="name">The Invite</);
  assert.match(html, /<span>2026<\/span><span>1h47<\/span>/);
});

test('CSS compartilhado sem recursos que o Chrome 94 da TV não entende', () => {
  const css = fs.readFileSync(new URL('../src/web/shared/theme.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const bad of ['color-mix', ':has(', '@container', 'dvh', 'svh', 'text-wrap', 'backdrop-filter', 'inset:', '&']) {
    assert.ok(!css.includes(bad), 'achou ' + bad);
  }
});

test('lastWatchedIndex acha o filme visto mais recentemente', () => {
  const p = (position, updatedAt) => ({ position, duration: 100, updatedAt });
  assert.equal(lastWatchedIndex([{ progress: null }, { progress: p(10, 5) }, { progress: p(20, 9) }, { progress: p(0, 99) }]), 2);
  assert.equal(lastWatchedIndex([{ progress: null }]), -1);
  assert.equal(lastWatchedIndex([]), -1);
});
