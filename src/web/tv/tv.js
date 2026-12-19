// Tela da TV. ES2017 (sem ?. e ??): o navegador da TV é o Samsung Browser 3.0 (Chrome 94).
// O navegador da TV fica com setas, OK e Voltar (docs/spike-results.md). A grade funciona com o
// cursor e também com as teclas que chegam à página (docs/superpowers/specs/2026-12-05-navegacao-design.md).
import { findCue, formatTime, nextSyncCue, syncOffset } from '/shared/cues.js';
import { cardHtml, posterHtml, metaHtml, esc, formatDuration, lastWatchedIndex } from '/shared/grid.js';

const KEY_RED = 403;    // lista: atualiza; popup: começar do início; filme: legendas
const KEY_GREEN = 404;  // lista: abre o filme destacado; popup: assiste ou continua; filme: toca/pausa
const KEY_YELLOW = 405; // sai do filme; fecha o popup
const KEY_BLUE = 406;   // liga/desliga a tela cheia
const KEY_STOP = 413;   // igual ao amarelo
const KEY_INFO = 457;   // lista: último filme visto; filme: mostra o tempo
// Teclas de mídia: só chegam no keyup, um toque por vez. No filme, ficam com o navegador.
const KEY_REWIND = 412; // lista: capa anterior
const KEY_FORWARD = 417; // lista: próxima capa
const KEY_PLAY = 415;   // lista: abre o popup; popup: assiste
const KEY_PAUSE = 19;
const KEY_PLAY_PAUSE = 463;
// ⏪ ⏩ ▶ ⏸ no filme: na TV Samsung o navegador cuida deles sozinho no <video> e eles só chegam no
// keyup; no Opera das TVs (Chrome 49) chegam no keydown e o navegador não faz nada, então a página faz.
const MOVIE_MEDIA_KEYS = [KEY_REWIND, KEY_FORWARD, KEY_PLAY, KEY_PAUSE, KEY_PLAY_PAUSE];
const SEEK_STEP = 10; // segundos, como os pulos do celular
const INTRO_MS = 5000; // ao começar um filme, a faixa de baixo com as teclas fica à vista
const STATUS_EVERY_MS = 5000;

const $ = id => document.getElementById(id);
const video = $('video');
const subtitleEl = $('subtitle');

let ws = null;
let movies = [];
let current = null;   // { movieId, subtitleId, offset, cues, cuesUpTo, ready, pendingStart }
let subtitleOptions = null;
let tune = null;      // acertando o tempo da legenda: { kind: 'sync', cue } | { kind: 'fine', step }
let cuesToken = 0;
let cuesTimer = 0;
const CUES_POLL_MS = 3000; // legenda embutida ainda saindo do arquivo: pede de novo
const CUES_RETRY_MS = 10000; // erro com a legenda pela metade: tenta de novo algumas vezes
const CUES_RETRIES = 5;
let toastTimer = 0;
let reloadWhenClosed = false; // capas chegaram com o popup aberto
let sel = -1; // capa destacada pelas teclas (-1: nenhuma; -2: a do último filme, ao voltar dele)
let lastMovieId = null;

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
  resolveSel();
  if (sel >= movies.length) sel = movies.length - 1;
  if (sel >= 0) select(sel);
}

// ---------- Destaque pelas teclas ----------

function cards() {
  return $('movies').querySelectorAll('.card');
}

function select(i) {
  const all = cards();
  if (!all.length) return;
  sel = Math.max(0, Math.min(all.length - 1, i));
  for (let k = 0; k < all.length; k++) all[k].classList.toggle('sel', k === sel);
  document.body.classList.add('keys');
  lastKeyAt = Date.now();
  all[sel].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function clearSelection() {
  sel = -1;
  document.body.classList.remove('keys');
  const old = $('movies').querySelector('.card.sel');
  if (old) old.classList.remove('sel');
}

// Mexer o cursor volta ao modo cursor: some o destaque das teclas. Ao rolar a página o navegador
// pode gerar um mousemove com o cursor parado; esse não conta.
let lastMouse = '';
let lastKeyAt = 0;
document.addEventListener('mousemove', e => {
  const at = e.clientX + ',' + e.clientY;
  if (at === lastMouse) return;
  lastMouse = at;
  if (Date.now() - lastKeyAt < 1000) return; // rolagem suave da última tecla ainda acontecendo
  if ($('list-screen').hidden) return; // na tela do filme, o destaque da lista fica guardado
  if (document.body.classList.contains('keys')) clearSelection();
});

function positionOf(movie) {
  return movie.progress && movie.progress.position > 0 ? movie.progress.position : 0;
}

// ---------- Popup do filme ----------

let dlgMovie = null;

/** Posição do cursor num clique; null se o clique veio de tecla (sem coordenadas): aí abre no centro. */
function cursorAt(e) {
  if (e.detail === 0 || (!e.clientX && !e.clientY)) return null;
  return { x: e.clientX, y: e.clientY };
}

/** at: posição do cursor no clique ({x, y}); o botão principal abre embaixo dele. Sem at: centro. */
function openMovie(movie, at) {
  dlgMovie = movie;
  const pos = positionOf(movie);
  const green = '<span class="key green"></span>';
  const acts = pos
    ? '<button data-act="cont">' + green + 'Continuar de ' + esc(formatTime(pos)) + '</button>' +
      '<button class="sec" data-act="start"><span class="key red"></span>Começar do início</button>'
    : '<button data-act="start">' + green + 'Assistir</button>';
  $('box').innerHTML = posterHtml(movie) + '<div><h2>' + esc(movie.title) + '</h2>' + metaHtml(movie) +
    '<div class="acts">' + acts + '<button class="close" data-act="close"><span class="key yellow"></span>Fechar</button></div></div>';
  const box = $('box');
  box.style.left = box.style.top = '0px';
  $('dlg').hidden = false;
  if (at) placeUnderCursor(box, at);
}

/** Desloca o popup para o botão principal ficar sob o cursor, sem sair da tela. */
function placeUnderCursor(box, at) {
  const b = box.querySelector('.acts button').getBoundingClientRect();
  const r = box.getBoundingClientRect();
  const m = 16;
  const clamp = (d, lo, hi) => Math.max(m - lo, Math.min(window.innerWidth - m - hi, d));
  const dx = clamp(at.x - (b.left + b.width / 2), r.left, r.right);
  const dy = Math.max(m - r.top, Math.min(window.innerHeight - m - r.bottom, at.y - (b.top + b.height / 2)));
  box.style.left = Math.round(dx) + 'px';
  box.style.top = Math.round(dy) + 'px';
}

/** Ação de um botão do popup: 'cont', 'start' ou 'close'. */
function popupAction(act) {
  const movie = dlgMovie;
  if (!movie) return;
  if (act === 'close') return closeMovie();
  closeMovie();
  startMovie(movie, act === 'cont' ? positionOf(movie) : 0);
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
  if (!card) return;
  clearSelection();
  openMovie(movies[Number(card.dataset.i)], cursorAt(e));
});

$('dlg').addEventListener('click', e => {
  if (e.target === $('dlg')) return closeMovie();
  const b = e.target.closest('[data-act]');
  if (b) popupAction(b.dataset.act);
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
  // Navegando pelas teclas: o destaque volta no filme que acabou de ser visto.
  if (sel >= 0 && lastMovieId) sel = -2;
  $('movie-screen').hidden = true;
  $('list-screen').hidden = false;
  // Na TV de 2013 (legacy-polyfills.js) quem rola é a página, e em tela cheia ela pode não rolar.
  if (document.documentElement.classList.contains('antiga')) exitFullscreen();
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
  $('fs-label').textContent = $('pbar-fs').textContent = isFullscreen() ? 'Sair da tela cheia' : 'Tela cheia';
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
      if (typeof cmd.offset === 'number') current.offset = cmd.offset; // cada legenda tem o seu atraso
      setSubtitle(cmd.subtitleId);
      if (tune) renderTune(); // o atraso agora é o da nova legenda
      if (!$('sub-menu').hidden) {
        // Trocada pelo celular com o quadro aberto: refaz a lista (as ferramentas dependem de ter
        // legenda) com o destaque nela.
        fillSubMenu();
      } else toast(cmd.subtitleId ? 'Legenda: ' + subtitleLabel(cmd.subtitleId) + (current.offset ? ' · atraso ' + formatOffset(current.offset) : '') : 'Sem legenda');
      return;
    case 'offset':
      if (!current) return;
      {
        // Eco de um toque do ajuste fino: com outros toques ainda a caminho, o valor de agora
        // já passou (o servidor soma), então espera o último eco para não piscar.
        if (nudges.count && Date.now() - nudges.at < 3000) {
          nudges.count--;
          if (nudges.count) return;
        } else nudges.count = 0;
        const echo = cmd.offset === current.offset; // eco do que a própria TV acabou de mandar
        current.offset = cmd.offset;
        renderSubtitle();
        if (!$('sub-menu').hidden && subStep === 'home' && !subOpening) fillSubMenu(); // atraso e "Zerar" em dia
        if (tune) renderTune(); // o painel já mostra o valor
        else if (!echo) toast('Atraso da legenda: ' + formatOffset(cmd.offset));
      }
      return;
    // Sincronizar pela fala pelo celular (a TV calcula: ela sabe o tempo exato do vídeo).
    case 'syncStart': return startSync();
    case 'syncNext': if (tune && tune.kind === 'sync') syncNext(); return;
    case 'syncHeard': if (tune && tune.kind === 'sync') syncHeard(); return;
    case 'syncCancel': if (tune && tune.kind === 'sync') endTune(); return;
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
    // Legenda nova, ou a mesma ainda pela metade (o servidor pode ter reiniciado): busca de novo.
    if (current.subtitleId !== cmd.subtitleId || current.cuesUpTo !== Infinity) setSubtitle(cmd.subtitleId);
    current.offset = cmd.offset;
    if (tune) renderTune();
    if (current.ready && Math.abs(video.currentTime - cmd.startAt) > 5) video.currentTime = cmd.startAt;
    return;
  }
  lastMovieId = cmd.movieId;
  endTune(true);
  current = {
    movieId: cmd.movieId, subtitleId: null, offset: cmd.offset || 0, cues: [], cuesUpTo: Infinity,
    ready: false, pendingStart: cmd.startAt || 0, intro: true,
  };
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
  endTune(true);
  current = null;
  closeSubMenu();
  video.pause();
  video.removeAttribute('src');
  video.load();
  subtitleEl.textContent = '';
  peekUntil = 0;
  introUntil = 0;
  updatePausedBar(); // sem filme: esconde a faixa e devolve a legenda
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
    sync: tune && tune.kind === 'sync' ? { text: tune.cue.text } : null,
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

let peekUntil = 0;
let peekTimer = 0;
let introUntil = 0;

// Começou a tocar um filme novo: a faixa de baixo, com as teclas, aparece por 5 s.
video.addEventListener('playing', () => {
  if (!current || !current.intro) return;
  current.intro = false;
  introUntil = Date.now() + INTRO_MS;
  updatePausedBar();
  clearTimeout(peekTimer);
  peekTimer = setTimeout(updatePausedBar, INTRO_MS + 100);
});

/**
 * Faixa de baixo: aparece com o filme pausado; por 5 s ao começar um filme (com as teclas, sem o
 * "Pausado"); ou por 5 s (só nome e tempo) ao apertar o Info ou pular.
 */
function updatePausedBar() {
  const paused = !!current && video.paused;
  const intro = !!current && !paused && Date.now() < introUntil;
  const peek = !!current && !paused && !intro && Date.now() < peekUntil;
  const bar = $('paused-bar');
  bar.hidden = !(paused || intro || peek);
  bar.classList.toggle('peek', peek);
  bar.classList.toggle('intro', intro);
  $('pbar-play').textContent = paused ? 'Play' : 'Pausar';
  subtitleEl.style.visibility = bar.hidden ? '' : 'hidden'; // a legenda ficaria por baixo da faixa
  // Acertando o tempo, as teclas da faixa (verde Play, vermelho Legendas…) não valem: as do painel, sim.
  bar.classList.toggle('tuning', !!tune);
  if (bar.hidden) return;
  const m = movies.filter(x => x.id === current.movieId)[0];
  $('pbar-title').textContent = m ? m.title : '';
  const dur = isFinite(video.duration) ? video.duration : 0;
  const pos = video.currentTime;
  $('pbar-fill').style.width = (dur ? Math.min(100, pos / dur * 100) : 0) + '%';
  $('paused-time').textContent = formatTime(pos) + (dur ? ' de ' + formatTime(dur) : '');
  const left = dur ? formatDuration(dur - pos) : '';
  $('pbar-left').textContent = left ? 'faltam ' + left : '';
}
video.addEventListener('timeupdate', () => { if (!$('paused-bar').hidden) updatePausedBar(); });

// ---------- Legendas ----------

function setSubtitle(subtitleId) {
  if (!current) return;
  // A fala do painel veio da legenda antiga; sem legenda, nenhuma ferramenta faz sentido.
  if (tune && ((tune.kind === 'sync' && subtitleId !== current.subtitleId) || !subtitleId)) endTune();
  current.subtitleId = subtitleId;
  current.cues = [];
  current.cuesUpTo = subtitleId ? -1 : Infinity; // -1: nada chegou ainda
  clearTimeout(cuesTimer);
  const token = ++cuesToken;
  renderSubtitle();
  if (subtitleId) fetchCues(token, current.movieId, subtitleId, 0);
}

/**
 * Busca as falas. A legenda embutida num MKV sai do arquivo aos poucos (o servidor precisa ler o
 * arquivo inteiro do pendrive): enquanto vier pela metade, pede de novo a cada 3 s.
 */
async function fetchCues(token, movieId, subtitleId, failures) {
  const stale = () => token !== cuesToken || !current || current.movieId !== movieId;
  try {
    const res = await fetch('/api/movies/' + movieId + '/subtitles/' + encodeURIComponent(subtitleId) + '/cues');
    if (!res.ok) throw new Error(res.status);
    const cues = await res.json();
    if (stale()) return;
    const partial = res.headers.get('X-Subtitle-Partial') === '1';
    current.cues = cues;
    current.cuesUpTo = partial ? Number(res.headers.get('X-Subtitle-Up-To')) || 0 : Infinity;
    renderSubtitle();
    if (partial) cuesTimer = setTimeout(() => { if (!stale()) fetchCues(token, movieId, subtitleId, 0); }, CUES_POLL_MS);
  } catch (e) {
    if (stale()) return;
    // Já vinha chegando aos poucos: um erro no meio (servidor reiniciando) não é o fim.
    if (current.cuesUpTo !== -1 && failures < CUES_RETRIES) {
      cuesTimer = setTimeout(() => { if (!stale()) fetchCues(token, movieId, subtitleId, failures + 1); }, CUES_RETRY_MS);
      return;
    }
    current.cuesUpTo = Infinity;
    renderSubtitle();
    toast('Não consegui carregar a legenda.');
  }
}

let lastText = '';
function renderSubtitle() {
  // Sincronizando pela fala: a legenda fora do tempo só atrapalharia.
  const syncing = !!tune && tune.kind === 'sync';
  const cue = current && current.cues.length && !syncing ? findCue(current.cues, video.currentTime, current.offset) : null;
  // Parte do filme que o servidor ainda não leu: avisa em vez de ficar sem nada.
  const loading = !cue && !syncing && !!current && !!current.subtitleId && video.currentTime - (current.offset || 0) > current.cuesUpTo;
  const text = cue ? cue.text : loading ? 'Carregando a legenda…' : '';
  if (text !== lastText) {
    subtitleEl.textContent = text;
    subtitleEl.classList.toggle('loading', loading);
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

// Quadro de legendas, em dois passos. Abrir pausa o filme. Com uma legenda escolhida, abre curto:
// "Trocar a legenda" e as duas formas de acertar o tempo (nada escondido, a poucos vermelhos). Sem
// legenda, abre direto na lista. O vermelho passa o destaque (sem aplicar); o verde, ou o clique
// (OK com a seta), escolhe. Na lista, escolher aplica e o filme continua; o amarelo volta à primeira
// tela (se veio dela) ou fecha.
let subChoices = [];
let subIndex = 0;       // destaque
let subStep = 'home';   // 'home' (primeira tela) ou 'list' (as legendas)
let subFromHome = false; // a lista foi aberta pela primeira tela: o amarelo volta para ela
let subResume = false;  // o filme tocava quando o quadro abriu: volta a tocar ao fechar
let subOpening = false;

async function openSubMenu(at) {
  if (!current || subOpening || !$('sub-menu').hidden) return;
  endTune(); // quadro e painel nunca juntos
  subOpening = true;
  subResume = !video.paused;
  video.pause();
  subFromHome = false;
  try { await fillSubMenu(at, current.subtitleId ? 'home' : 'list'); } finally { subOpening = false; }
}

/** Monta o quadro no passo `step` (sem ele, refaz o passo em que está). */
async function fillSubMenu(at, step) {
  const movieId = current.movieId;
  if (!subtitleOptions) {
    try {
      subtitleOptions = await (await fetch('/api/movies/' + movieId + '/subtitles')).json();
    } catch (e) {
      subtitleOptions = [];
    }
  }
  if (!current || current.movieId !== movieId) return;
  if (!video.paused) return; // voltou a tocar (▶ do controle) antes de a lista chegar: desiste de abrir
  subStep = step || subStep;
  if (!current.subtitleId) { // sem legenda, nada a acertar: só a lista, e o amarelo fecha
    subStep = 'list';
    subFromHome = false;
  }
  const list = [{ id: null, label: 'Sem legenda' }].concat(subtitleOptions);
  if (subStep === 'home') {
    subChoices = [
      { change: true, label: 'Trocar a legenda', tag: list.length + ' opções' },
      { tool: 'sync', label: 'Acertar o tempo pela fala' },
      { tool: 'fine', label: 'Ajuste fino do tempo' },
    ];
    // Por último (o menos usado, e para não zerar sem querer); só com atraso.
    if (current.offset) subChoices.push({ zero: true, label: 'Zerar o atraso (' + formatOffset(current.offset) + ')' });
    subIndex = 0;
    $('sub-now-label').textContent = subtitleLabel(current.subtitleId);
    $('sub-now-offset').textContent = current.offset ? '· atraso ' + formatOffset(current.offset) : '';
  } else {
    subChoices = list;
    subIndex = Math.max(0, subChoices.map(o => o.id).indexOf(current.subtitleId || null));
  }
  $('sub-title').textContent = subStep === 'list' && subFromHome ? 'Trocar a legenda' : 'Legenda';
  $('sub-now').hidden = subStep !== 'home';
  $('sub-hint-green').textContent = subStep === 'home' ? 'escolher' : 'escolher e continuar';
  $('sub-close-label').textContent = subStep === 'list' && subFromHome ? 'Voltar' : 'Cancelar';
  const ul = $('sub-options');
  ul.textContent = '';
  subChoices.forEach((o, i) => {
    const li = document.createElement('li');
    const b = button(o.label, o.tool ? 'tool' : '', () => {
      subIndex = i;
      confirmSubtitle();
    });
    if (o.tag) b.setAttribute('data-tag', o.tag);
    li.appendChild(b);
    ul.appendChild(li);
  });
  markSubtitle();
  const menu = $('sub-menu');
  if (step) menu.style.transform = ''; // refeito por mudança do celular (sem step): fica onde está
  menu.hidden = false;
  ul.scrollTop = 0; // depois de aparecer: escondido, o navegador pode ignorar
  showCurrentOption(false);
  if (at) placeMenuUnderCursor(menu, at);
}

/** Destaque (.current) e, na lista, a legenda em uso (.active). */
function markSubtitle() {
  const bs = $('sub-options').querySelectorAll('button');
  const active = subStep === 'list' ? subChoices.map(o => o.id).indexOf(current ? current.subtitleId || null : null) : -1;
  for (let i = 0; i < bs.length; i++) {
    bs[i].classList.toggle('current', i === subIndex);
    bs[i].classList.toggle('active', i === active);
  }
  showCurrentOption(true);
}

/** Rola a lista (comprida) para o item destacado ficar à vista; título e dicas ficam sempre fixos. */
function showCurrentOption(smooth) {
  const list = $('sub-options');
  const cur = list.querySelector('button.current');
  if ($('sub-menu').hidden || !cur) return;
  const m = list.getBoundingClientRect();
  const b = cur.getBoundingClientRect();
  const pad = 8;
  let top = list.scrollTop;
  if (subIndex === 0) top = 0;
  else if (b.top < m.top + pad) top += b.top - m.top - pad;
  else if (b.bottom > m.bottom - pad) top += b.bottom - m.bottom + pad;
  else return;
  if (smooth) list.scrollTo({ top: top, behavior: 'smooth' });
  else list.scrollTop = top;
}

/** Verde (ou clique): faz o que o item destacado diz. */
function confirmSubtitle() {
  const choice = subChoices[subIndex];
  if (!choice || subOpening) return;
  if (choice.change) {
    subFromHome = true;
    fillSubMenu(null, 'list'); // o quadro continua aberto, agora com as legendas
    return;
  }
  if (choice.zero) {
    command({ type: 'setOffset', offset: 0 });
    closeSubMenu(true);
    return;
  }
  if (choice.tool) {
    if (!tuneReady()) return; // o quadro fica aberto, com o filme como estava
    // As ferramentas precisam do filme tocando: o quadro fecha e o filme continua.
    subResume = true;
    closeSubMenu(true);
    if (choice.tool === 'sync') startSync(); else startFine();
    return;
  }
  const id = choice.id;
  if (!current || id !== (current.subtitleId || null)) command({ type: 'setSubtitle', subtitleId: id });
  closeSubMenu(true);
}

/** Amarelo (ou ⏹, ou o botão): na lista aberta pela primeira tela, volta para ela; senão fecha. */
function backSubMenu() {
  if (subStep === 'list' && subFromHome && current && current.subtitleId) {
    subFromHome = false;
    fillSubMenu(null, 'home');
  } else closeSubMenu(true);
}

/** Vermelho: abre o quadro; com ele aberto, passa o destaque para o próximo item. */
function subtitleKey() {
  if ($('sub-menu').hidden) openSubMenu();
  else if (subChoices.length) {
    subIndex = (subIndex + 1) % subChoices.length;
    markSubtitle();
  }
}

/** Desloca o quadro para a legenda atual ficar sob o cursor, sem sair da tela. */
function placeMenuUnderCursor(menu, at) {
  const cur = menu.querySelector('button.current');
  if (!cur) return;
  const b = cur.getBoundingClientRect();
  const r = menu.getBoundingClientRect();
  const m = 16;
  const dx = Math.max(m - r.left, Math.min(window.innerWidth - m - r.right, at.x - (b.left + b.width / 2)));
  const dy = Math.max(m - r.top, Math.min(window.innerHeight - m - r.bottom, at.y - (b.top + b.height / 2)));
  menu.style.transform = 'translate(' + Math.round(dx) + 'px,' + Math.round(dy) + 'px)';
}

/** Fecha o quadro. Com `resume`, o filme volta a tocar se tocava quando o quadro abriu. */
function closeSubMenu(resume) {
  const wasOpen = !$('sub-menu').hidden;
  $('sub-menu').hidden = true;
  if (resume && wasOpen && subResume && current) playVideo();
  subResume = false;
  if (current && !video.paused) armIdle();
}

// ---------- Acertar o tempo da legenda ----------
// Pela fala (principal): a TV mostra uma fala e a pessoa aperta o verde quando ouvir o ator dizê-la;
// o atraso sai do instante do toque. Ajuste fino: vermelho e verde movem a legenda em passos.

const FINE_STEPS = [0.1, 0.5, 1, 5];
const nudges = { count: 0, at: 0 }; // toques do ajuste fino cujo eco ainda não voltou

function formatOffset(v) {
  const n = Number(v) || 0;
  return (n > 0 ? '+' : '') + String(n).replace('.', ',') + ' s';
}

const SYNC_LEAD = 4; // a fala mostrada vem uns segundos à frente: dá tempo de ler, e cobre legenda um pouco atrasada
const MAX_OFFSET = 600;
const clampOffset = v => Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, v));

function tuneReady() {
  if (!current || !current.subtitleId) { toast('Escolha uma legenda primeiro.'); return false; }
  if (!current.cues.length) { toast('A legenda ainda está carregando.'); return false; }
  return true;
}

/** Próxima fala para sincronizar a partir de `after`; avisa se não houver. */
function pickSyncCue(after) {
  const cue = nextSyncCue(current.cues, after);
  if (!cue) toast(current.cuesUpTo !== Infinity ? 'A legenda ainda está carregando.' : 'Não há mais falas nesta legenda.');
  return cue;
}

const syncNow = () => video.currentTime - (current.offset || 0) + SYNC_LEAD;

function startSync() {
  if (!tuneReady()) return;
  const cue = pickSyncCue(syncNow());
  if (!cue) return;
  tune = { kind: 'sync', cue };
  if (video.paused) playVideo();
  renderTune();
  renderSubtitle();
  updatePausedBar();
  sendStatus();
}

function syncNext() {
  // Depois da fala atual, e nunca uma que já ficou para trás no filme.
  const cue = pickSyncCue(Math.max(tune.cue.start, syncNow()));
  if (!cue) return;
  tune.cue = cue;
  renderTune();
  sendStatus();
}

function syncHeard() {
  if (video.paused) return; // com o filme parado, o instante do toque não diz nada
  const offset = clampOffset(syncOffset(tune.cue, video.currentTime));
  current.offset = offset;
  command({ type: 'setOffset', offset });
  endTune();
  toast('Legenda acertada: ' + formatOffset(offset) + '. Se faltar pouco, use o ajuste fino.', 5000);
}

function startFine() {
  if (!tuneReady()) return;
  tune = { kind: 'fine', step: 0.5 };
  if (video.paused) playVideo();
  renderTune();
  updatePausedBar();
}

function fineMove(sign) {
  // O servidor soma (nudgeOffset): toques rápidos não se perdem com o eco chegando no meio.
  const offset = clampOffset(Math.round(((current.offset || 0) + sign * tune.step) * 10) / 10);
  current.offset = offset === 0 ? 0 : offset;
  nudges.count++;
  nudges.at = Date.now();
  command({ type: 'nudgeOffset', delta: sign * tune.step });
  renderSubtitle();
  renderTune();
}

function fineStep() {
  tune.step = FINE_STEPS[(FINE_STEPS.indexOf(tune.step) + 1) % FINE_STEPS.length];
  renderTune();
}

/** Fecha o painel. `quiet`: o filme acabou ou trocou (não avisa ninguém). */
function endTune(quiet) {
  if (!tune) return;
  const wasSync = tune.kind === 'sync';
  tune = null;
  $('tune').hidden = true;
  if (quiet) return;
  updatePausedBar();
  renderSubtitle();
  if (wasSync) sendStatus();
}

function keyButton(color, label, onClick) {
  const b = document.createElement('button');
  b.className = 'pkey';
  if (color) {
    const dot = document.createElement('span');
    dot.className = 'key ' + color;
    b.appendChild(dot);
  }
  b.appendChild(document.createTextNode(label));
  b.addEventListener('click', onClick);
  return b;
}

function hint(text) {
  const span = document.createElement('span');
  span.className = 'hint';
  span.textContent = text;
  return span;
}

function renderTune() {
  if (!tune) return;
  const keys = $('tune-keys');
  keys.textContent = '';
  const text = $('tune-text');
  if (tune.kind === 'sync') {
    $('tune-title').textContent = 'Aperte o verde quando ouvir esta fala:';
    text.className = 'tune-text';
    text.textContent = '«' + tune.cue.text + '»';
    keys.appendChild(keyButton('green', 'Ouvi agora', () => { if (tune) syncHeard(); }));
    keys.appendChild(keyButton('red', 'Outra fala', () => { if (tune) syncNext(); }));
    keys.appendChild(keyButton('yellow', 'Cancelar', () => endTune()));
    keys.appendChild(hint('Já passou? Volte um pouco com ⏪'));
  } else {
    $('tune-title').textContent = 'Tempo da legenda';
    text.className = 'tune-text value';
    text.textContent = formatOffset(current ? current.offset : 0);
    const step = String(tune.step).replace('.', ',') + ' s';
    keys.appendChild(keyButton('red', 'Mais tarde', () => { if (tune) fineMove(1); }));
    keys.appendChild(keyButton('green', 'Mais cedo', () => { if (tune) fineMove(-1); }));
    keys.appendChild(keyButton('', 'Info: passo de ' + step, () => { if (tune) fineStep(); }));
    keys.appendChild(keyButton('yellow', 'Pronto', () => endTune()));
  }
  $('tune').hidden = false;
}

/** Teclas com o painel aberto. */
function tuneKey(k) {
  if (k === KEY_YELLOW || k === KEY_STOP) return endTune();
  if (k === KEY_GREEN && video.paused) return playVideo(); // pausado: o verde volta a tocar
  if (tune.kind === 'sync') {
    if (k === KEY_GREEN) syncHeard();
    else if (k === KEY_RED) syncNext();
  } else if (k === KEY_RED) fineMove(1);
  else if (k === KEY_GREEN) fineMove(-1);
  else if (k === KEY_INFO) fineStep();
}

/** Info no filme: mostra a faixa de baixo (nome e tempo) por 5 s. */
function showTime() {
  if (!current) return;
  introUntil = 0;
  peekUntil = Date.now() + 5000;
  updatePausedBar();
  clearTimeout(peekTimer);
  peekTimer = setTimeout(updatePausedBar, 5100);
}

function toast(text, ms) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms || 2500);
}

// ---------- Teclas e botões ----------

const popupOpen = () => !$('dlg').hidden;
const onList = () => !current && !$('list-screen').hidden;

document.addEventListener('keydown', e => {
  const k = e.keyCode;
  if (e.repeat) { e.preventDefault(); return; } // tecla segurada não abre e já começa o filme
  if (k === KEY_BLUE) { e.preventDefault(); toggleFullscreen(); return; }
  if (popupOpen()) {
    if (k === KEY_YELLOW || k === KEY_STOP || e.key === 'Escape') { e.preventDefault(); closeMovie(); }
    else if (k === KEY_GREEN) { e.preventDefault(); popupMain(); }
    else if (k === KEY_RED) { e.preventDefault(); popupAction('start'); }
    return;
  }
  if (current) {
    if (subOpening && (k === KEY_GREEN || k === KEY_RED)) { e.preventDefault(); return; } // quadro abrindo
    // Painel aberto: as teclas dele (o Info só no ajuste fino; pela fala, continua mostrando o tempo).
    if (tune && ([KEY_RED, KEY_GREEN, KEY_YELLOW, KEY_STOP].indexOf(k) >= 0 || (k === KEY_INFO && tune.kind === 'fine'))) {
      e.preventDefault();
      tuneKey(k);
      return;
    }
    if (MOVIE_MEDIA_KEYS.indexOf(k) >= 0) {
      e.preventDefault();
      if (!tune && $('sub-menu').hidden) movieMediaKey(k);
      return;
    }
    if (k === KEY_RED) { e.preventDefault(); subtitleKey(); }
    else if (!$('sub-menu').hidden && k === KEY_GREEN) { e.preventDefault(); confirmSubtitle(); }
    else if (!$('sub-menu').hidden && (k === KEY_YELLOW || k === KEY_STOP)) { e.preventDefault(); backSubMenu(); }
    else if (k === KEY_GREEN) { e.preventDefault(); if (video.paused) playVideo(); else video.pause(); }
    else if (k === KEY_YELLOW || k === KEY_STOP) { e.preventDefault(); exitMovie(); }
    else if (k === KEY_INFO) { e.preventDefault(); showTime(); }
    return;
  }
  if (!onList()) return;
  if (k === KEY_RED) { e.preventDefault(); refreshList(); }
  else if (k === KEY_GREEN) { e.preventDefault(); openSelected(); }
  else if (k === KEY_INFO) { e.preventDefault(); select(Math.max(0, lastWatchedIndex(movies))); }
});

/** ⏪ ⏩ pulam 10 s (e mostram o tempo); ▶ e ⏯ tocam ou pausam (o controle pode ter um botão só); ⏸ pausa. */
function movieMediaKey(k) {
  if (k === KEY_FORWARD || k === KEY_REWIND) {
    if (!current.ready) return;
    const dur = isFinite(video.duration) ? video.duration : Infinity;
    video.currentTime = Math.max(0, Math.min(dur - 1, video.currentTime + (k === KEY_FORWARD ? SEEK_STEP : -SEEK_STEP)));
    showTime();
  } else if (k === KEY_PAUSE) video.pause();
  else if (video.paused) playVideo();
  else video.pause();
}

/** Verde ou ▶ na lista: abre o filme destacado (sem destaque, destaca o primeiro). */
/** Destaque pendente da volta de um filme (sel = -2): resolve agora. */
function resolveSel() {
  if (sel === -2) sel = Math.max(0, movies.map(m => m.id).indexOf(lastMovieId));
}

function openSelected() {
  resolveSel();
  if (sel < 0) select(0);
  else if (movies[sel]) openMovie(movies[sel]);
}

/** Verde ou ▶ no popup: o botão principal (Continuar, ou Assistir). */
function popupMain() {
  if (dlgMovie) popupAction(positionOf(dlgMovie) ? 'cont' : 'start');
}

// Teclas de mídia: só na lista e no popup. No filme o navegador já as aplica sozinho no <video>.
document.addEventListener('keyup', e => {
  if (current) return;
  const k = e.keyCode;
  if (popupOpen()) {
    if (k === KEY_PLAY) popupMain();
    return;
  }
  if (!onList()) return;
  resolveSel();
  // Dá a volta: do último, ⏩ vai para o primeiro; do primeiro, ⏪ vai para o último.
  const n = cards().length;
  if (k === KEY_FORWARD) select(sel < 0 ? 0 : (sel + 1) % n);
  else if (k === KEY_REWIND) select(sel < 0 ? 0 : (sel - 1 + n) % n);
  else if (k === KEY_PLAY) openSelected();
});

// Seta do navegador: some 3 s depois do cursor parar, com o filme rodando (sem os controles
// nativos do vídeo, que faziam isso antes). Volta ao mexer o cursor ou ao pausar.
let idleTimer = 0;
let idleMouse = '';
function armIdle(e) {
  if (e && e.type === 'mousemove') {
    const at = e.clientX + ',' + e.clientY;
    if (at === idleMouse) return; // mousemove do navegador com o cursor parado
    idleMouse = at;
  }
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (current && !video.paused && $('sub-menu').hidden) document.body.classList.add('idle');
  }, 3000);
}
document.addEventListener('mousemove', armIdle);
video.addEventListener('play', armIdle);
video.addEventListener('pause', () => { clearTimeout(idleTimer); document.body.classList.remove('idle'); });
// O filme voltou a tocar por fora (celular, ▶ do controle): o quadro de legendas fecha sem trocar.
video.addEventListener('play', () => { if (!$('sub-menu').hidden) closeSubMenu(false); });

document.addEventListener('fullscreenchange', updateFullscreenHint);
document.addEventListener('webkitfullscreenchange', updateFullscreenHint);
$('btn-subs').addEventListener('click', e => openSubMenu(cursorAt(e)));
$('btn-play').addEventListener('click', () => { if (video.paused) playVideo(); else video.pause(); });
$('btn-fs').addEventListener('click', toggleFullscreen);
// Sem os controles nativos: clicar no vídeo toca/pausa, e clicar na barra pula para aquele ponto.
video.addEventListener('click', () => {
  if (!current || !$('sub-menu').hidden) return; // com o quadro aberto, só escolhendo ou cancelando
  if (video.paused) playVideo(); else video.pause();
});
$('pbar-track').addEventListener('click', e => {
  const r = $('pbar-track').getBoundingClientRect();
  if (!current || !isFinite(video.duration) || !r.width) return;
  video.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * video.duration;
});
$('btn-exit').addEventListener('click', exitMovie);
$('sub-close').addEventListener('click', backSubMenu);
$('fs-btn').addEventListener('click', toggleFullscreen);
// No navegador da TV o OK do controle conta como tecla, então o botão clicado ficaria com foco
// "de teclado" e a borda azul presa nele. Depois de cada clique, o foco sai: só o cursor acende a borda.
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) b.blur();
});
async function refreshList() {
  await fetch('/api/rescan', { method: 'POST' }).catch(() => {});
  loadMovies();
}
$('refresh').addEventListener('click', refreshList);


updateFullscreenHint();
loadMovies();
connect();
