// Usado pela TV, pelo celular e pelos testes. ES2017, sem dependências.

/**
 * A fala que aparece no instante `time - offset` (offset positivo atrasa a legenda).
 * As falas vêm ordenadas por início. Com sobreposição, vence a que começou por último.
 */
export function findCue(cues, time, offset) {
  const t = time - (offset || 0);
  let lo = 0;
  let hi = cues.length - 1;
  let last = -1; // última fala com start <= t
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= t) { last = mid; lo = mid + 1; } else hi = mid - 1;
  }
  // Volta algumas falas para achar uma que ainda não terminou (sobreposição).
  for (let i = last; i >= 0 && i > last - 10; i--) {
    if (cues[i].end >= t) return cues[i];
  }
  return null;
}

function pad(n) {
  return n < 10 ? '0' + n : String(n);
}

/** 59 → '0:59'; 3723 → '1:02:03' */
export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? h + ':' + pad(m) + ':' + pad(sec) : m + ':' + pad(sec);
}
