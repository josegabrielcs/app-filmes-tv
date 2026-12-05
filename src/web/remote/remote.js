// Controle pelo celular.
import { formatTime } from '/shared/cues.js';
import { cardHtml, posterHtml, metaHtml, formatDuration, esc } from '/shared/grid.js';

const $ = id => document.getElementById(id);

let ws = null;
let state = null;
let stateAt = 0;       // quando o último state chegou (para estimar a posição entre um status e outro)
let movies = [];
let dragging = false;
let offset = 0; // atraso local: dois toques rápidos somam antes de o state voltar
const subtitleCache = new Map(); // movieId → SubtitleOption[]
let reloadWhenClosed = false; // capas chegaram com o painel aberto

// ---------- Conexão ----------

function connect() {
  ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws');
  ws.onopen = () => {
    $('conn').hidden = true;
    send({ type: 'hello', role: 'remote' });
  };
  ws.onmessage = ev => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.type === 'state') onState(msg.state);
    else if (msg.type === 'library') onLibraryChanged();
  };
  ws.onclose = () => {
    $('conn').hidden = false;
    // Sem o notebook, não dá para saber da TV: mostra "não conectada" e apaga os botões de assistir.
    if (state) { state = { ...state, tvConnected: false }; renderTvStatus(); renderSheetTv(); }
    setTimeout(connect, 2000);
  };
}

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function command(cmd) {
  send({ type: 'command', command: cmd });
}

// ---------- Estado ----------

function onState(next) {
  const movieChanged = !state || state.movieId !== next.movieId;
  const stopped = state && state.movieId && !next.movieId;
  state = next;
  stateAt = Date.now();
  renderTvStatus();
  renderSheetTv();
  $('now').hidden = !state.movieId;
  // Filme na TV: a tela é só o controle dele (sem a lista nem a busca embaixo).
  document.body.classList.toggle('playing', !!state.movieId);
  if (state.movieId) {
    $('now-title').textContent = state.title || '';
    offset = state.offset;
    $('off-value').textContent = $('off-label').textContent = formatOffset(offset);
    renderSync();
    if (movieChanged) { renderHero(); fillNowSubtitles(); }
    else { $('now-sub').value = state.subtitleId || ''; updateSubLabel(); }
  } else {
    closeNowSheet();
  }
  renderPosition();
  if (stopped) loadMovies(); // atualiza o "Continuar de…"
}

function estimatedPosition() {
  if (!state) return 0;
  let pos = state.position;
  if (!state.paused && state.tvConnected) pos += (Date.now() - stateAt) / 1000;
  return state.duration > 0 ? Math.min(pos, state.duration) : pos;
}

function renderPosition() {
  if (!state || !state.movieId) return;
  const pos = estimatedPosition();
  const seek = $('seek');
  seek.max = String(Math.max(0, Math.floor(state.duration)));
  if (!dragging) seek.value = String(Math.floor(pos));
  $('now-pos').textContent = formatTime(dragging ? Number(seek.value) : pos);
  const shown = dragging ? Number(seek.value) : pos;
  $('now-left').textContent = state.duration > 0 ? 'faltam ' + (formatDuration(state.duration - shown) || '1min') : '';
  if (lastPaused !== state.paused) {
    lastPaused = state.paused;
    $('toggle').innerHTML = state.paused ? ICON_PLAY : ICON_PAUSE;
    $('toggle').setAttribute('aria-label', state.paused ? 'Tocar' : 'Pausar');
    $('now-status').textContent = state.paused ? 'Pausado na TV' : 'Tocando na TV';
  }
}

const ICON_PLAY = '<svg width="34" height="34" viewBox="0 0 24 24" fill="#23282e" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z"/></svg>';
const ICON_PAUSE = '<svg width="32" height="32" viewBox="0 0 24 24" fill="#23282e" aria-hidden="true"><rect x="5" y="4" width="5" height="16" rx="1"/><rect x="14" y="4" width="5" height="16" rx="1"/></svg>';
let lastPaused = null;

/** Capa de fundo, ano e duração do filme que está tocando (da lista de filmes). */
function renderHero() {
  if (!state || !state.movieId) return;
  const movie = movies.find(m => m.id === state.movieId);
  const poster = movie && movie.poster;
  $('hero-art').innerHTML = poster ? `<img src="${esc(poster)}" alt="">` : '';
  $('hero-art').parentElement.classList.toggle('no-art', !poster);
  $('now-meta').innerHTML = movie ? metaHtml(movie) : '';
}

function updateSubLabel() {
  const select = $('now-sub');
  const opt = select.options[select.selectedIndex];
  $('sub-label').textContent = opt ? opt.textContent : 'Sem legenda';
}
setInterval(renderPosition, 500);

function formatOffset(offset) {
  const v = Number(offset) || 0;
  return (v > 0 ? '+' : '') + String(v).replace('.', ',') + ' s';
}

async function subtitlesFor(movieId) {
  if (!subtitleCache.has(movieId)) {
    try {
      const res = await fetch(`/api/movies/${movieId}/subtitles`);
      subtitleCache.set(movieId, res.ok ? await res.json() : []);
    } catch {
      return [];
    }
  }
  return subtitleCache.get(movieId);
}

async function fillNowSubtitles() {
  const movieId = state.movieId;
  const options = await subtitlesFor(movieId);
  if (!state || state.movieId !== movieId) return;
  const select = $('now-sub');
  select.textContent = '';
  for (const o of [{ id: '', label: 'Sem legenda' }, ...options]) {
    const opt = document.createElement('option');
    opt.value = o.id;
    opt.textContent = o.label;
    select.appendChild(opt);
  }
  select.value = state.subtitleId || '';
  updateSubLabel();
}

// ---------- Tocando: botões ----------

$('toggle').addEventListener('click', () => command({ type: 'toggle' }));
$('back10').addEventListener('click', () => command({ type: 'seekBy', delta: -10 }));
$('fwd10').addEventListener('click', () => command({ type: 'seekBy', delta: 10 }));
$('stop').addEventListener('click', () => command({ type: 'stop', movieId: state && state.movieId }));
function setOffset(value) {
  offset = Math.round(value * 10) / 10 || 0; // décimos; || 0 evita "-0"
  $('off-value').textContent = $('off-label').textContent = formatOffset(offset);
  command({ type: 'setOffset', offset });
}
// Os botões mandam o quanto somar (o servidor soma): toques rápidos não se perdem quando o
// estado de um toque chega no meio do seguinte. O número na tela já mostra a soma.
for (const b of document.querySelectorAll('[data-off]')) {
  b.addEventListener('click', () => {
    const delta = Number(b.dataset.off);
    offset = Math.max(-600, Math.min(600, Math.round((offset + delta) * 10) / 10)) || 0;
    $('off-value').textContent = $('off-label').textContent = formatOffset(offset);
    command({ type: 'nudgeOffset', delta });
  });
}
$('off-zero').addEventListener('click', () => setOffset(0));

// Sincronizar pela fala: quem escolhe a fala e calcula o atraso é a TV (ela sabe o tempo exato do
// vídeo); o celular mostra a fala que a TV mandou e avisa quando a pessoa ouviu.
let syncAskedAt = 0;
function renderSync() {
  const sync = state && state.sync;
  if (sync) {
    syncAskedAt = 0;
    $('sync-note').hidden = true;
  }
  $('sync-box').hidden = !sync;
  $('sync-start').hidden = !!sync || !state || !state.subtitleId;
  if (sync) $('sync-text').textContent = '«' + sync.text + '»';
}
$('sync-start').addEventListener('click', () => {
  $('sync-note').hidden = true;
  command({ type: 'syncStart' });
  // A TV pode recusar (legenda carregando, fim das falas): o aviso aparece lá.
  syncAskedAt = Date.now();
  setTimeout(() => {
    if (syncAskedAt && Date.now() - syncAskedAt >= 1400 && !(state && state.sync)) $('sync-note').hidden = false;
  }, 1500);
});
$('sync-heard').addEventListener('click', () => command({ type: 'syncHeard' }));
$('sync-next').addEventListener('click', () => command({ type: 'syncNext' }));
$('sync-cancel').addEventListener('click', () => command({ type: 'syncCancel' }));
$('now-sub').addEventListener('change', e => {
  updateSubLabel();
  command({ type: 'setSubtitle', subtitleId: e.target.value || null });
});

// Painel de legenda e atraso: aberto pela caixa da legenda.
function closeNowSheet() { $('now-sheet').hidden = true; }
$('open-sub').addEventListener('click', () => { $('now-sheet').hidden = false; });
$('now-sheet-close').addEventListener('click', closeNowSheet);
$('now-sheet').addEventListener('click', e => { if (e.target === $('now-sheet')) closeNowSheet(); });

const seek = $('seek');
seek.addEventListener('input', () => {
  dragging = true;
  $('now-pos').textContent = formatTime(Number(seek.value));
});
seek.addEventListener('change', () => {
  dragging = false;
  command({ type: 'seek', to: Number(seek.value) });
});

// ---------- Lista ----------

async function loadMovies() {
  reloadWhenClosed = false;
  try {
    movies = await (await fetch('/api/movies')).json();
  } catch {
    movies = [];
  }
  renderMovies();
}

/** Faixa da TV na barra de baixo: conectada ou não (o endereço aparece ao tocar). */
function renderTvStatus() {
  const on = !!(state && state.tvConnected);
  $('tv-dot').classList.toggle('off', !on);
  $('tv-state').textContent = on ? 'TV conectada' : 'TV não conectada';
}
renderTvStatus();

const fold = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

function renderMovies() {
  const q = fold($('search').value.trim());
  const shown = movies.filter(m => !q || fold(m.title).includes(q));
  $('empty').hidden = shown.length > 0;
  $('empty').textContent = movies.length
    ? 'Nenhum filme com esse nome.'
    : 'Nenhum filme encontrado. Confira se o pendrive está conectado e toque em atualizar, embaixo.';
  $('movies').innerHTML = shown.map(m => cardHtml(m, movies.indexOf(m))).join('');
  renderHero(); // a capa do filme tocando pode ter chegado agora
}

$('movies').addEventListener('click', e => {
  const card = e.target.closest('.card');
  if (card) openSheet(movies[Number(card.dataset.i)]);
});

function onLibraryChanged() {
  if (!$('sheet').hidden) { reloadWhenClosed = true; return; }
  loadMovies();
}

$('search').addEventListener('input', renderMovies);
$('refresh').addEventListener('click', async () => {
  await fetch('/api/rescan', { method: 'POST' }).catch(() => {});
  subtitleCache.clear();
  loadMovies();
});

// ---------- Folha de escolha ----------

async function openSheet(movie) {
  $('sheet-art').innerHTML = posterHtml(movie);
  $('sheet-title').textContent = movie.title;
  $('sheet-meta').innerHTML = metaHtml(movie);
  const subsEl = $('sheet-subs');
  subsEl.textContent = 'Carregando legendas…';
  const actions = $('sheet-actions');
  actions.textContent = '';
  $('sheet').hidden = false;

  const options = await subtitlesFor(movie.id);
  const remembered = movie.progress ? movie.progress.subtitleId : undefined;
  const suggested = options.find(o => o.suggested);
  const selected = remembered !== undefined ? remembered : (suggested ? suggested.id : null);

  subsEl.textContent = '';
  for (const o of [{ id: '', label: 'Sem legenda' }, ...options]) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'sub';
    input.value = o.id;
    input.checked = (selected || '') === o.id;
    label.appendChild(input);
    label.appendChild(document.createTextNode(o.label + (o.suggested && o.id !== '' ? ' · sugerida' : '')));
    subsEl.appendChild(label);
  }

  const play = startAt => {
    if (!state || !state.tvConnected) return; // sem TV, não abre o filme
    const checked = subsEl.querySelector('input:checked');
    const subtitleId = checked && checked.value ? checked.value : null;
    const offset = movie.progress ? movie.progress.offset || 0 : 0;
    command({ type: 'play', movieId: movie.id, title: movie.title, subtitleId, offset, startAt });
    closeSheet();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const pos = movie.progress && movie.progress.position > 0 ? movie.progress.position : 0;
  const add = (text, cls, fn) => {
    const b = document.createElement('button');
    b.textContent = text;
    if (cls) b.className = cls;
    b.addEventListener('click', fn);
    actions.appendChild(b);
  };
  if (pos) {
    add('Continuar de ' + formatTime(pos), 'primary', () => play(pos));
    add('Começar do início', '', () => play(0));
  } else {
    add('Assistir', 'primary', () => play(0));
  }
  renderSheetTv();
}

/** Sem TV conectada, os botões de assistir ficam apagados, com o aviso. */
function renderSheetTv() {
  const on = !!(state && state.tvConnected);
  $('sheet-no-tv').hidden = on;
  for (const b of $('sheet-actions').querySelectorAll('button')) b.disabled = !on;
}

function closeSheet() {
  $('sheet').hidden = true;
  if (reloadWhenClosed) loadMovies();
}
$('sheet-cancel').addEventListener('click', closeSheet);

// Endereço para a TV: a qualquer hora, pela faixa da TV embaixo.
function closeAddr() { $('addr-sheet').hidden = true; }
$('open-addr').addEventListener('click', () => {
  $('addr-sheet').hidden = false;
  window.fillAddress('addr-');
  const img = $('addr-sheet').querySelector('img');
  img.src = '/api/address/qr.svg?' + Date.now(); // a internet pode ter mudado
});
$('addr-close').addEventListener('click', closeAddr);
$('addr-sheet').addEventListener('click', e => { if (e.target === $('addr-sheet')) closeAddr(); });
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) closeSheet(); });

loadMovies();
connect();
