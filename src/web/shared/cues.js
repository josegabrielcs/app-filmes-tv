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

// ---------- Sincronizar pela fala ----------

// Entre ouvir a fala e o toque chegar: reação da pessoa e atraso do controle. Calibrar no uso.
export const SYNC_REACTION = 0.3;
const SYNC_GAP = 1; // silêncio antes da fala, para o começo dela ficar claro
const SYNC_WINDOW = 60; // procura a fala no próximo minuto, para ninguém esperar muito
// Só música/símbolos, "[risos]"/"(música)", ou trecho cantado (começa ou termina com ♪): ruins para sincronizar.
const NOT_SPEECH = /^[\s♪♫#*\-–—.…]*$|^[[(][^\])]*[\])]$|^[♪♫]|[♪♫]$/;

function speech(cue) {
  const text = cue.text.replace(/\n/g, ' ').trim();
  return !NOT_SPEECH.test(text) && text.split(/\s+/).length >= 2;
}

/**
 * A próxima fala boa para sincronizar que começa depois de `after` (tempo da legenda): com pelo
 * menos duas palavras, que não seja música ou efeito, e depois de 1 s sem fala, dentro do próximo
 * minuto. Sem nenhuma assim, a primeira fala com palavras. null se a legenda acabou.
 */
export function nextSyncCue(cues, after) {
  let fallback = null;
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (c.start <= after || !speech(c)) continue;
    if (fallback && c.start > after + SYNC_WINDOW) break;
    const prev = cues[i - 1];
    if (!prev || c.start - prev.end >= SYNC_GAP) return c;
    if (!fallback) fallback = c;
  }
  return fallback;
}

/** O atraso que faz a fala `cue` aparecer no instante `heardAt` do vídeo (em décimos de segundo). */
export function syncOffset(cue, heardAt, reaction) {
  const r = reaction === undefined ? SYNC_REACTION : reaction;
  const v = Math.round((heardAt - r - cue.start) * 10) / 10;
  return v === 0 ? 0 : v;
}
