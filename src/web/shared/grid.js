// Grade de capas, usada pela TV, pelo celular e pelos testes. ES2017, sem dependências e sem DOM.

/** Escapa texto para entrar em HTML. */
export function esc(value) {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 5940 → "1h39", 2880 → "48min" (mesma regra do servidor, em names.js). */
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds / 60);
  if (total < 60) return total + 'min';
  return Math.floor(total / 60) + 'h' + String(total % 60).padStart(2, '0');
}

/** Fração já vista (0 a 1), ou 0 se o filme não foi começado. */
export function watchedRatio(movie) {
  const p = movie.progress;
  if (!p || !(p.position > 0)) return 0;
  const total = p.duration > 0 ? p.duration : movie.duration;
  return total > 0 ? Math.min(1, p.position / total) : 0;
}

/** Põe primeiro o filme visto mais recentemente (com progresso); os outros ficam na ordem de antes. */
export function lastWatchedFirst(movies) {
  let best = -1;
  movies.forEach((m, i) => {
    const p = m.progress;
    if (p && p.position > 0 && (best < 0 || (p.updatedAt || 0) > (movies[best].progress.updatedAt || 0))) best = i;
  });
  return best <= 0 ? movies.slice() : [movies[best]].concat(movies.slice(0, best), movies.slice(best + 1));
}

/** Capa (imagem com carregamento preguiçoso, ou capa desenhada) com a barra de progresso. */
export function posterHtml(movie) {
  const inner = movie.poster
    ? `<img src="${esc(movie.poster)}" alt="" loading="lazy" decoding="async">`
    : `<span class="drawn"><span>${esc(movie.title)}</span>${movie.year ? `<em>${esc(movie.year)}</em>` : ''}</span>`;
  const ratio = watchedRatio(movie);
  const bar = ratio > 0 ? `<span class="bar"><i style="width:${Math.max(3, Math.round(ratio * 100))}%"></i></span>` : '';
  return `<span class="art">${inner}${bar}</span>`;
}

/** Ano à esquerda e duração à direita. */
export function metaHtml(movie) {
  return `<span class="meta"><span>${movie.year ? esc(movie.year) : ''}</span><span>${esc(formatDuration(movie.duration))}</span></span>`;
}

/** Um item da grade. `index` vai em data-i para achar o filme no clique. */
export function cardHtml(movie, index) {
  return `<li><button class="card" data-i="${index}" aria-label="${esc(movie.title)}">${posterHtml(movie)}` +
    `<span class="name">${esc(movie.title)}</span>${metaHtml(movie)}</button></li>`;
}
