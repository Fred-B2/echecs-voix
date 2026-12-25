// État d'une partie, sans affichage ni réseau : coups joués, fin de partie, fusion avec l'autre joueur.
import { Chess } from '../vendor/chess.js';

export const other = (color) => (color === 'w' ? 'b' : 'w');
export const toUci = (m) => m.from + m.to + (m.promotion || '');
const fromUci = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

export class Match {
  constructor({ round = 1, hostColor = 'w', moves = [], over = null } = {}) {
    this.round = round;
    this.hostColor = hostColor;
    this.over = over; // { type: 'resign', by } ou { type: 'draw' }
    this.moves = [];
    this.chess = new Chess();
    for (const uci of moves) this.play(fromUci(uci));
  }

  /** Joue un coup ; lève une erreur s'il est illégal. */
  play(move) {
    const played = this.chess.move(move);
    this.moves.push(toUci(played));
    return played;
  }

  get turn() { return this.chess.turn(); }
  get finished() { return Boolean(this.over) || this.chess.isGameOver(); }

  /** { winner: 'w' | 'b' | null, reason } une fois la partie terminée, sinon null. */
  get result() {
    const c = this.chess;
    if (c.isCheckmate()) return { winner: other(c.turn()), reason: 'mat' };
    if (this.over?.type === 'resign') return { winner: other(this.over.by), reason: 'abandon' };
    if (this.over?.type === 'draw') return { winner: null, reason: 'accord' };
    if (c.isStalemate()) return { winner: null, reason: 'pat' };
    if (c.isThreefoldRepetition()) return { winner: null, reason: 'repetition' };
    if (c.isInsufficientMaterial()) return { winner: null, reason: 'materiel' };
    if (c.isDraw()) return { winner: null, reason: 'cinquante' };
    return null;
  }

  next() {
    return new Match({ round: this.round + 1, hostColor: other(this.hostColor) });
  }

  serialize() {
    return { round: this.round, hostColor: this.hostColor, moves: [...this.moves], over: this.over };
  }

  /** Relit un état reçu ou sauvegardé. Renvoie null s'il est invalide ou contient un coup illégal. */
  static parse(raw) {
    try {
      if (!raw || !Number.isInteger(raw.round) || raw.round < 1) return null;
      if (raw.hostColor !== 'w' && raw.hostColor !== 'b') return null;
      if (!Array.isArray(raw.moves) || raw.moves.length > 2000) return null;
      if (!raw.moves.every((m) => typeof m === 'string' && /^([a-h][1-8]){2}[qrbn]?$/.test(m))) return null;
      let over = null;
      if (raw.over?.type === 'draw') over = { type: 'draw' };
      if (raw.over?.type === 'resign' && /^[wb]$/.test(raw.over.by)) over = { type: 'resign', by: raw.over.by };
      return new Match({ round: raw.round, hostColor: raw.hostColor, moves: raw.moves, over });
    } catch {
      return null;
    }
  }
}

/**
 * Compare l'état local à celui reçu de l'adversaire.
 * - me : ma couleur dans la partie locale
 * - restoring : première synchronisation depuis l'ouverture de la page (j'accepte alors de récupérer mes propres coups)
 * - drawOffered : j'ai proposé la nulle, l'adversaire peut donc la conclure
 * Renvoie { kind: 'same' | 'behind' | 'moves' | 'replace' | 'conflict', moves?, match? }.
 */
export function reconcile(local, remote, { me, restoring = false, drawOffered = false } = {}) {
  if (!local) return { kind: 'replace', match: remote };
  if (remote.round < local.round) return { kind: 'behind' };
  if (remote.round > local.round) {
    const allowed = restoring || (local.finished && remote.round === local.round + 1);
    return allowed ? { kind: 'replace', match: remote } : { kind: 'conflict' };
  }
  if (remote.hostColor !== local.hostColor) return { kind: 'conflict' };

  const shared = Math.min(local.moves.length, remote.moves.length);
  for (let i = 0; i < shared; i++) if (local.moves[i] !== remote.moves[i]) return { kind: 'conflict' };

  const extra = remote.moves.slice(shared);
  if (!restoring) {
    const mine = extra.some((_, i) => ((shared + i) % 2 === 0 ? 'w' : 'b') === me);
    if (mine) return { kind: 'conflict' };
  }
  let over = null;
  if (remote.over && !local.over) {
    const legit = restoring || (remote.over.type === 'draw' ? drawOffered : remote.over.by !== me);
    if (!legit) return { kind: 'conflict' };
    over = remote.over;
  }
  if (extra.length || over) return { kind: 'moves', moves: extra.map(fromUci), over };
  if (local.moves.length > remote.moves.length || (local.over && !remote.over)) return { kind: 'behind' };
  return { kind: 'same' };
}
