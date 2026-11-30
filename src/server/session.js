/** @typedef {{ movieId: string|null, title: string|null, position: number, duration: number, paused: boolean, subtitleId: string|null, offset: number, tvConnected: boolean }} SessionState */

/** @returns {SessionState} */
export function initialState() {
  return { movieId: null, title: null, position: 0, duration: 0, paused: true, subtitleId: null, offset: 0, tvConnected: false };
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
    return {
      state: { ...state, movieId: cmd.movieId, title: typeof cmd.title === 'string' ? cmd.title : null,
        position: startAt, duration: 0, paused: false, subtitleId, offset },
      toTv: { type: 'load', movieId: cmd.movieId, subtitleId, offset, startAt },
    };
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
      return { state: { ...state, subtitleId: cmd.subtitleId }, toTv: { type: 'subtitle', subtitleId: cmd.subtitleId } };
    }
    case 'setOffset': {
      if (!isNum(cmd.offset)) return none;
      const offset = roundOffset(cmd.offset);
      return { state: { ...state, offset }, toTv: { type: 'offset', offset } };
    }
    case 'stop':
      if (cmd.movieId && cmd.movieId !== state.movieId) return none; // stop atrasado de outro filme
      return { state: { ...initialState(), tvConnected: state.tvConnected }, toTv: { type: 'stop' } };
    default:
      return none;
  }
}

function roundOffset(offset) {
  // Math.round arredonda -1.25 para -1; o atraso é simétrico, então arredonda o valor absoluto.
  const r = Math.sign(offset) * Math.round(Math.abs(offset) * 2) / 2;
  return r === 0 ? 0 : r;
}

/** O que a TV relata vira a verdade. */
export function applyStatus(state, { position, duration, paused } = {}) {
  if (!state.movieId) return state;
  return {
    ...state,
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
