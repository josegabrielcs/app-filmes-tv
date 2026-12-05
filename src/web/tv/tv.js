// Tela da TV. ES2017 (sem ?. e ??): o navegador da TV é o Samsung Browser 3.0 (Chrome 94).
// O navegador da TV fica com setas, OK e Voltar (docs/spike-results.md): a lista é uma grade de
// capas para o cursor, e só as teclas coloridas chegam à página.
import { findCue, formatTime } from '/shared/cues.js';
import { cardHtml, posterHtml, metaHtml, esc } from '/shared/grid.js';

const KEY_GREEN = 404;  // abre/fecha as legendas
const KEY_YELLOW = 405; // sai do filme; na lista, fecha o popup
const KEY_BLUE = 406;   // liga/desliga a tela cheia
const STATUS_EVERY_MS = 5000;

const $ = id => document.getElementById(id);
const video = $('video');
const subtitleEl = $('subtitle');

let ws = null;
let movies = [];
let current = null;   // { movieId, subtitleId, offset, cues, ready, pendingStart }
let subtitleOptions = null;
let cuesToken = 0;
let toastTimer = 0;
let reloadWhenClosed = false; // capas chegaram com o popup aberto

// ---------- Conexão ----------

function connect() {
  ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws');
  ws.onopen = () => {
    $('conn').hidden = true;
    // Conta o que está tocando: se o servidor reiniciou, ele retoma daqui; se só a conexão caiu,
    // a posição da TV vale mais que a do último status.
    send({ type: 'hello', role: 'tv', current: currentInfo() });
  };
  ws.onmessage = ev => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.type === 'command') handleCommand(msg.command);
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

function currentInfo() {
  if (!current || !current.ready) return null;
  return {
    movieId: current.movieId,
    position: video.currentTime,
    duration: isFinite(video.duration) ? video.duration : 0,
    paused: video.paused,
    subtitleId: current.subtitleId,
    offset: current.offset,
  };
}

/** Sai do filme: manda a posição exata antes, para o progresso não ficar até 5 s atrasado. */
function exitMovie() {
  if (!current) return;
  sendStatus();
  command({ type: 'stop', movieId: current.movieId });
}

// ---------- Lista ----------

async function loadMovies() {
  reloadWhenClosed = false;
  try {
    const res = await fetch('/api/movies');
    movies = await res.json();
  } catch (e) {
    movies = [];
  }
  renderMovies();
}

function button(text, className, onClick) {
  const b = document.createElement('button');
  b.textContent = text;
  if (className) b.className = className;
  b.addEventListener('click', onClick);
  return b;
}

function renderMovies() {
  $('list-empty').hidden = movies.length > 0;
  $('movies').innerHTML = movies.map(cardHtml).join('');
}

function positionOf(movie) {
  return movie.progress && movie.progress.position > 0 ? movie.progress.position : 0;
}

// ---------- Popup do filme ----------

let dlgMovie = null;

function openMovie(movie) {
  dlgMovie = movie;
  const pos = positionOf(movie);
  const acts = pos
    ? '<button data-act="cont">Continuar de ' + esc(formatTime(pos)) + '</button>' +
      '<button class="sec" data-act="start">Começar do início</button>'
    : '<button data-act="start">Assistir</button>';
  $('box').innerHTML = posterHtml(movie) + '<div><h2>' + esc(movie.title) + '</h2>' + metaHtml(movie) +
    '<div class="acts">' + acts + '<button class="close" data-act="close"><span class="key yellow"></span>Fechar</button></div></div>';
  $('dlg').hidden = false;
}

function closeMovie() {
  if ($('dlg').hidden) return;
  $('dlg').hidden = true;
  dlgMovie = null;
  if (reloadWhenClosed) loadMovies();
}

function onLibraryChanged() {
  if ($('list-screen').hidden) return; // ao voltar para a lista ela é recarregada
  if (!$('dlg').hidden) { reloadWhenClosed = true; return; }
  loadMovies();
}

$('movies').addEventListener('click', e => {
  const card = e.target.closest('.card');
  if (card) openMovie(movies[Number(card.dataset.i)]);
});

$('dlg').addEventListener('click', e => {
  if (e.target === $('dlg')) return closeMovie();
  const b = e.target.closest('[data-act]');
  if (!b || !dlgMovie) return;
  const movie = dlgMovie;
  if (b.dataset.act === 'close') return closeMovie();
  closeMovie();
  startMovie(movie, b.dataset.act === 'cont' ? positionOf(movie) : 0);
});

async function startMovie(movie, startAt) {
  enterFullscreen(); // ainda dentro do clique, que libera a tela cheia
  let subtitleId = null;
  let offset = 0;
  if (movie.progress) {
    subtitleId = movie.progress.subtitleId;
    offset = movie.progress.offset || 0;
  } else {
    try {
      const options = await (await fetch('/api/movies/' + movie.id + '/subtitles')).json();
      const suggested = options.filter(o => o.suggested)[0];
      if (suggested) subtitleId = suggested.id;
    } catch (e) { /* sem legenda */ }
  }
  command({ type: 'play', movieId: movie.id, title: movie.title, subtitleId, offset, startAt });
}

function showList() {
  $('movie-screen').hidden = true;
  $('list-screen').hidden = false;
  loadMovies();
}

// ---------- Filme ----------

function isFullscreen() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}

// A tela cheia só é aceita logo após um clique ou tecla na própria TV. Um filme iniciado pelo
// celular não tem esse gesto, então a TV avisa para apertar o azul. Como a tela cheia vale
// para a página inteira, ligada na lista continua ligada nos filmes.
function updateFullscreenHint() {
  const el = document.documentElement;
  $('fs-btn').hidden = !(el.requestFullscreen || el.webkitRequestFullscreen);
  $('fs-label').textContent = isFullscreen() ? 'Sair da tela cheia' : 'Tela cheia';
}

/** onFail: chamado se o navegador recusar (sem gesto do usuário na TV). */
function enterFullscreen(onFail) {
  const el = document.documentElement;
  if (isFullscreen()) return;
  const f = el.requestFullscreen || el.webkitRequestFullscreen;
  const fail = typeof onFail === 'function' ? onFail : function () {};
  if (!f) return fail();
  try {
    const p = f.call(el);
    if (p && p.catch) p.catch(fail);
  } catch (e) { fail(); }
}

function exitFullscreen() {
  const f = document.exitFullscreen || document.webkitExitFullscreen;
  if (!f || !isFullscreen()) return;
  try {
    const p = f.call(document);
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* já saiu */ }
}

function toggleFullscreen() {
  if (isFullscreen()) exitFullscreen();
  else enterFullscreen(() => toast('A TV não deixou ligar a tela cheia.', 5000));
}

function handleCommand(cmd) {
  if (!cmd) return;
  switch (cmd.type) {
    case 'load': return load(cmd);
    case 'pause': if (current) video.pause(); return;
    case 'resume': if (current) playVideo(); return;
    case 'seek': if (current) video.currentTime = cmd.to; return;
    case 'subtitle':
      if (!current) return;
      setSubtitle(cmd.subtitleId);
      toast(cmd.subtitleId ? 'Legenda: ' + subtitleLabel(cmd.subtitleId) : 'Sem legenda');
      return;
    case 'offset':
      if (!current) return;
      current.offset = cmd.offset;
      renderSubtitle();
      toast('Atraso da legenda: ' + (cmd.offset > 0 ? '+' : '') + String(cmd.offset).replace('.', ',') + ' s');
      return;
    case 'stop': return stopMovie();
  }
}

function load(cmd) {
  closeMovie();
  $('list-screen').hidden = true;
  $('movie-screen').hidden = false;
  enterFullscreen(() => toast('Aperte o botão azul para tela cheia.', 6000));
  // Mesma TV reconectando no meio do mesmo filme: não recarrega o vídeo.
  if (current && current.movieId === cmd.movieId && video.getAttribute('src')) {
    if (current.subtitleId !== cmd.subtitleId) setSubtitle(cmd.subtitleId);
    current.offset = cmd.offset;
    if (current.ready && Math.abs(video.currentTime - cmd.startAt) > 5) video.currentTime = cmd.startAt;
    return;
  }
  current = { movieId: cmd.movieId, subtitleId: null, offset: cmd.offset || 0, cues: [], ready: false, pendingStart: cmd.startAt || 0 };
  subtitleOptions = null;
  closeSubMenu();
  subtitleEl.textContent = '';
  video.src = '/media/' + encodeURIComponent(cmd.movieId);
  setSubtitle(cmd.subtitleId);
  playVideo();
}

function playVideo() {
  const p = video.play();
  if (p && p.catch) {
    p.catch(err => {
      // Sem um clique na TV (filme iniciado pelo celular ou página recarregada), o navegador
      // pode barrar o play automático.
      if (current && err && err.name === 'NotAllowedError') {
        toast('Aperte ▶ no controle da TV para começar.', 8000);
        updatePausedBar();
        sendStatus();
      }
    });
  }
}

video.addEventListener('loadedmetadata', () => {
  if (!current) return;
  if (current.pendingStart > 0 && current.pendingStart < video.duration) video.currentTime = current.pendingStart;
  current.pendingStart = 0;
  current.ready = true;
  sendStatus();
});

function stopMovie() {
  current = null;
  closeSubMenu();
  video.pause();
  video.removeAttribute('src');
  video.load();
  subtitleEl.textContent = '';
  $('paused-bar').hidden = true;
  showList();
}

function sendStatus(ended) {
  if (!current || !current.ready) return;
  const duration = isFinite(video.duration) ? video.duration : 0;
  send({
    type: 'status',
    movieId: current.movieId,
    position: ended ? duration : video.currentTime,
    duration,
    paused: video.paused,
  });
}

['pause', 'play', 'seeked'].forEach(t => video.addEventListener(t, () => {
  sendStatus();
  updatePausedBar();
}));
video.addEventListener('ended', () => {
  if (!current) return;
  sendStatus(true);
  command({ type: 'stop', movieId: current.movieId });
});
video.addEventListener('error', () => {
  if (current) toast('Este arquivo não toca na TV.', 8000);
});
setInterval(() => { if (current && !video.paused) sendStatus(); }, STATUS_EVERY_MS);

function updatePausedBar() {
  const show = !!current && video.paused;
  $('paused-bar').hidden = !show;
  if (show) {
    $('paused-time').textContent = 'Pausado · ' + formatTime(video.currentTime) + ' / ' + formatTime(video.duration);
  }
}

// ---------- Legendas ----------

async function setSubtitle(subtitleId) {
  if (!current) return;
  current.subtitleId = subtitleId;
  current.cues = [];
  renderSubtitle();
  if (!subtitleId) return;
  const token = ++cuesToken;
  const movieId = current.movieId;
  try {
    const res = await fetch('/api/movies/' + movieId + '/subtitles/' + encodeURIComponent(subtitleId) + '/cues');
    if (!res.ok) throw new Error(res.status);
    const cues = await res.json();
    if (token !== cuesToken || !current || current.movieId !== movieId) return;
    current.cues = cues;
    renderSubtitle();
  } catch (e) {
    if (token === cuesToken) toast('Não consegui carregar a legenda.');
  }
}

let lastText = '';
function renderSubtitle() {
  const cue = current && current.cues.length ? findCue(current.cues, video.currentTime, current.offset) : null;
  const text = cue ? cue.text : '';
  if (text !== lastText) {
    subtitleEl.textContent = text;
    lastText = text;
  }
}

video.addEventListener('timeupdate', renderSubtitle);
let lastFrame = 0;
function tick(now) {
  if (now - lastFrame >= 250) {
    lastFrame = now;
    if (current) renderSubtitle();
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

function subtitleLabel(id) {
  const o = (subtitleOptions || []).filter(x => x.id === id)[0];
  return o ? o.label : id.replace(/^file:/, '');
}

async function openSubMenu() {
  if (!current) return;
  const movieId = current.movieId;
  if (!subtitleOptions) {
    try {
      subtitleOptions = await (await fetch('/api/movies/' + movieId + '/subtitles')).json();
    } catch (e) {
      subtitleOptions = [];
    }
  }
  if (!current || current.movieId !== movieId) return;
  const ul = $('sub-options');
  ul.textContent = '';
  const choices = [{ id: null, label: 'Sem legenda' }].concat(subtitleOptions);
  choices.forEach(o => {
    const li = document.createElement('li');
    const b = button(o.label, o.id === current.subtitleId ? 'current' : '', () => {
      command({ type: 'setSubtitle', subtitleId: o.id });
      closeSubMenu();
    });
    li.appendChild(b);
    ul.appendChild(li);
  });
  $('sub-menu').hidden = false;
}

function closeSubMenu() {
  $('sub-menu').hidden = true;
}

function toggleSubMenu() {
  if ($('sub-menu').hidden) openSubMenu(); else closeSubMenu();
}

function toast(text, ms) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms || 2500);
}

// ---------- Teclas e botões ----------

document.addEventListener('keydown', e => {
  if (e.keyCode === KEY_BLUE) { e.preventDefault(); toggleFullscreen(); return; }
  if (!$('dlg').hidden) {
    if (e.keyCode === KEY_YELLOW || e.key === 'Escape') { e.preventDefault(); closeMovie(); }
    return;
  }
  if (!current) return;
  if (e.keyCode === KEY_GREEN) { e.preventDefault(); toggleSubMenu(); }
  else if (e.keyCode === KEY_YELLOW) { e.preventDefault(); exitMovie(); }
});
// As teclas de mídia (▶ ⏸ ⏪ ⏩) o navegador já aplica sozinho no <video>; não tratar aqui.

document.addEventListener('fullscreenchange', updateFullscreenHint);
document.addEventListener('webkitfullscreenchange', updateFullscreenHint);
$('btn-subs').addEventListener('click', openSubMenu);
$('btn-exit').addEventListener('click', exitMovie);
$('sub-close').addEventListener('click', closeSubMenu);
$('fs-btn').addEventListener('click', toggleFullscreen);
// No navegador da TV o OK do controle conta como tecla, então o botão clicado ficaria com foco
// "de teclado" e a borda azul presa nele. Depois de cada clique, o foco sai: só o cursor acende a borda.
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) b.blur();
});
$('refresh').addEventListener('click', async () => {
  await fetch('/api/rescan', { method: 'POST' }).catch(() => {});
  loadMovies();
});

video.setAttribute('controlsList', 'nofullscreen'); // a tela cheia é a da página, para a legenda aparecer

updateFullscreenHint();
loadMovies();
connect();
