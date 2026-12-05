// Controle pelo celular.
import { formatTime } from '/shared/cues.js';
import { cardHtml, posterHtml, metaHtml } from '/shared/grid.js';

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
  $('tv-off').hidden = state.tvConnected;
  $('now').hidden = !state.movieId;
  if (state.movieId) {
    $('now-title').textContent = state.title || '';
    offset = state.offset;
    $('off-value').textContent = formatOffset(offset);
    if (movieChanged) fillNowSubtitles();
    else $('now-sub').value = state.subtitleId || '';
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
  $('now-dur').textContent = formatTime(state.duration);
  $('toggle').textContent = state.paused ? '▶' : '⏸';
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
}

// ---------- Tocando: botões ----------

$('toggle').addEventListener('click', () => command({ type: 'toggle' }));
$('back10').addEventListener('click', () => command({ type: 'seekBy', delta: -10 }));
$('fwd10').addEventListener('click', () => command({ type: 'seekBy', delta: 10 }));
$('stop').addEventListener('click', () => command({ type: 'stop', movieId: state && state.movieId }));
function changeOffset(delta) {
  offset = Math.round((offset + delta) * 2) / 2;
  $('off-value').textContent = formatOffset(offset);
  command({ type: 'setOffset', offset });
}
$('off-minus').addEventListener('click', () => changeOffset(-0.5));
$('off-plus').addEventListener('click', () => changeOffset(0.5));
$('now-sub').addEventListener('change', e => command({ type: 'setSubtitle', subtitleId: e.target.value || null }));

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

const fold = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

function renderMovies() {
  const q = fold($('search').value.trim());
  const shown = movies.filter(m => !q || fold(m.title).includes(q));
  $('empty').hidden = shown.length > 0;
  $('empty').textContent = movies.length
    ? 'Nenhum filme com esse nome.'
    : 'Nenhum filme encontrado. Confira se o pendrive está conectado e toque em ↻.';
  $('movies').innerHTML = shown.map(m => cardHtml(m, movies.indexOf(m))).join('');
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
}

function closeSheet() {
  $('sheet').hidden = true;
  if (reloadWhenClosed) loadMovies();
}
$('sheet-cancel').addEventListener('click', closeSheet);
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) closeSheet(); });

loadMovies();
connect();
