// Sauvegarde sur l'appareil, pour reprendre une partie après une coupure ou un rechargement.
const PREFIX = 'echecs-voix:';
const KEEP = 12;

export function read(key, fallback = null) {
  try { return JSON.parse(localStorage.getItem(PREFIX + key)) ?? fallback; } catch { return fallback; }
}
export function write(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* navigation privée : tant pis */ }
  return value;
}

export function saveGame(code, { role, state }) {
  const games = read('games', {});
  games[code] = { role, state, at: Date.now() };
  const kept = Object.entries(games).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP);
  write('games', Object.fromEntries(kept));
}
export const loadGame = (code) => read('games', {})[code] || null;
export const saveLocal = (state) => write('local', { state, at: Date.now() });

/** La dernière partie commencée et non terminée, en ligne ou sur cet écran. */
export function latest() {
  const all = Object.entries(read('games', {})).map(([code, g]) => ({ code, ...g }));
  const local = read('local');
  if (local) all.push(local);
  return all.filter((g) => g.state?.moves?.length && !g.state.over && !g.state.done).sort((a, b) => b.at - a.at)[0] || null;
}
