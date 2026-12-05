/**
 * `sync`: sincronização pela fala em andamento na TV ({ text } da fala esperada), ou null.
 * `offsets`: o atraso de cada legenda do filme (id → segundos); `offset` é o da legenda em uso.
 * @typedef {{ movieId: string|null, title: string|null, position: number, duration: number, paused: boolean, subtitleId: string|null, offset: number, offsets: Record<string, number>, tvConnected: boolean, sync: { text: string }|null }} SessionState
 */

/** @returns {SessionState} */
export function initialState() {
  return { movieId: null, title: null, position: 0, duration: 0, paused: true, subtitleId: null, offset: 0, offsets: {}, tvConnected: false, sync: null };
}

const MAX_OFFSETS = 50;

/** Só pares id → número, e no máximo MAX_OFFSETS. */
export function cleanOffsets(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const k of Object.keys(v).slice(0, MAX_OFFSETS)) {
    if (k.length <= 500 && isNum(v[k]) && v[k] !== 0) out[k] = roundOffset(v[k]);
  }
  return out;
}

/** O atraso `offset` vale para a legenda em uso e fica gravado para ela. */
function withOffset(state, offset) {
  const offsets = { ...state.offsets };
  if (state.subtitleId) {
    const known = Object.hasOwn(offsets, state.subtitleId);
    if (!offset) delete offsets[state.subtitleId];
    // Uma legenda nova além do limite vale agora, mas não fica gravada.
    else if (known || Object.keys(offsets).length < MAX_OFFSETS) offsets[state.subtitleId] = offset;
  }
  return { ...state, offset: state.subtitleId ? offset : 0, offsets };
}

const isNum = v => typeof v === 'number' && Number.isFinite(v);

function clampPosition(state, to) {
  const t = Math.max(0, to);
  return state.duration > 0 ? Math.min(t, state.duration) : t;
}

function seek(state, to) {
  const position = clampPosition(state, to);
  return { state: { ...state, position }, toTv: { type: 'seek', to: position } };
}

/**
 * Aplica um comando do celular ou da TV.
 * @returns {{ state: SessionState, toTv: object|null }}
 */
export function applyCommand(state, cmd) {
  const none = { state, toTv: null };
  if (!cmd || typeof cmd !== 'object') return none;

  if (cmd.type === 'play') {
    if (typeof cmd.movieId !== 'string' || !cmd.movieId) return none;
    const subtitleId = typeof cmd.subtitleId === 'string' ? cmd.subtitleId : null;
    const offset = isNum(cmd.offset) ? roundOffset(cmd.offset) : 0;
    const startAt = isNum(cmd.startAt) ? Math.max(0, cmd.startAt) : 0;
    const next = withOffset({ ...state, movieId: cmd.movieId, title: typeof cmd.title === 'string' ? cmd.title : null,
      position: startAt, duration: 0, paused: false, subtitleId, offsets: cleanOffsets(cmd.offsets), sync: null }, offset);
    return { state: next, toTv: { type: 'load', movieId: cmd.movieId, subtitleId, offset: next.offset, startAt } };
  }

  if (!state.movieId) return none;

  switch (cmd.type) {
    case 'toggle': {
      const paused = !state.paused;
      return { state: { ...state, paused }, toTv: { type: paused ? 'pause' : 'resume' } };
    }
    case 'seek':
      return isNum(cmd.to) ? seek(state, cmd.to) : none;
    case 'seekBy':
      return isNum(cmd.delta) ? seek(state, state.position + cmd.delta) : none;
    case 'setSubtitle': {
      if (cmd.subtitleId !== null && typeof cmd.subtitleId !== 'string') return none;
      // Cada legenda volta com o atraso gravado para ela (ou nenhum).
      const id = cmd.subtitleId;
      const offset = id && Object.hasOwn(state.offsets, id) ? state.offsets[id] : 0;
      return { state: { ...state, subtitleId: id, offset }, toTv: { type: 'subtitle', subtitleId: id, offset } };
    }
    // Toque de ajuste (TV ou celular): soma aqui, para dois toques seguidos não se perderem.
    case 'nudgeOffset': {
      if (!isNum(cmd.delta)) return none;
      const next = withOffset(state, roundOffset(state.offset + cmd.delta));
      return { state: next, toTv: { type: 'offset', offset: next.offset } };
    }
    case 'setOffset': {
      if (!isNum(cmd.offset)) return none;
      const next = withOffset(state, roundOffset(cmd.offset));
      return { state: next, toTv: { type: 'offset', offset: next.offset } };
    }
    // Sincronização pela fala pedida pelo celular: quem calcula é a TV, que sabe o tempo exato do vídeo.
    case 'syncStart':
    case 'syncNext':
    case 'syncHeard':
    case 'syncCancel':
      return { state, toTv: { type: cmd.type } };
    case 'stop':
      if (cmd.movieId && cmd.movieId !== state.movieId) return none; // stop atrasado de outro filme
      return { state: { ...initialState(), tvConnected: state.tvConnected }, toTv: { type: 'stop' } };
    default:
      return none;
  }
}

const MAX_OFFSET = 600; // 10 min para cada lado

function roundOffset(offset) {
  // Décimos de segundo. Math.round arredonda -1.25 para -1; o atraso é simétrico, então arredonda o valor absoluto.
  const clamped = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, offset));
  const r = Math.sign(clamped) * Math.round(Math.abs(clamped) * 10) / 10;
  return r === 0 ? 0 : r;
}

function syncOf(v) {
  if (v === null) return null;
  return v && typeof v === 'object' && typeof v.text === 'string' ? { text: v.text.slice(0, 500) } : undefined;
}

/** O que a TV relata vira a verdade. */
export function applyStatus(state, { position, duration, paused, sync } = {}) {
  if (!state.movieId) return state;
  const s = syncOf(sync);
  return {
    ...state,
    sync: s === undefined ? state.sync : s,
    position: isNum(position) ? Math.max(0, position) : state.position,
    duration: isNum(duration) && duration > 0 ? duration : state.duration,
    paused: typeof paused === 'boolean' ? paused : state.paused,
  };
}

export function withTvConnected(state, connected) {
  return { ...state, tvConnected: !!connected };
}

/** O load para retomar uma TV que (re)conectou, ou null se não há filme. */
export function loadCommandFor(state) {
  if (!state.movieId) return null;
  return { type: 'load', movieId: state.movieId, subtitleId: state.subtitleId, offset: state.offset, startAt: state.position };
}
