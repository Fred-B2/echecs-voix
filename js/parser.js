// Comprend un coup d'échecs dit (ou écrit) en français, en le comparant aux coups légaux.

export const PIECE_NAMES = { p: 'pion', n: 'cavalier', b: 'fou', r: 'tour', q: 'dame', k: 'roi' };
const FRENCH_SAN = { R: 'k', D: 'q', T: 'r', F: 'b', C: 'n' };

// Ce que la reconnaissance vocale écrit souvent à la place d'une lettre ou d'un chiffre isolé.
const FILE_WORDS = {
  a: 'a ah ha as', b: 'b be bee bes baie', c: 'c ce ces ses sait sais se', d: 'd de des dee dais',
  e: 'e eu eux euh heu et est oeuf oeufs he', f: 'f ef effe', g: 'g j jet geai', h: 'h ache hache ash hash',
};
const RANK_WORDS = {
  1: '1 un une hein', 2: '2 deux', 3: '3 trois troie', 4: '4 quatre cat', 5: '5 cinq',
  6: '6 six si', 7: '7 sept cet cette set', 8: '8 huit',
};
const PIECE_WORDS = {
  p: 'pion pions', n: 'cavalier cavaliers chevalier cheval chevaux', b: 'fou fous fout foot', r: 'tour tours',
  q: 'dame dames reine reines', k: 'roi rois roy',
};
const CAPTURE = new Set('prend prends prendre pris prise capture capturer mange manger attaque attaquer x fois croque tue'.split(' '));
const PROMOTE = new Set('promotion promu promue promeut devient transforme ='.split(' '));

const invert = (table) => {
  const map = new Map();
  for (const [key, words] of Object.entries(table)) for (const w of words.split(' ')) map.set(w, key);
  return map;
};
const files = invert(FILE_WORDS);
const ranks = invert(RANK_WORDS);
const pieces = invert(PIECE_WORDS);

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/[’']/g, "'")
    .replace(/(^|\s)à(?=\s|$)/g, ' vers ')
    .replace(/\bj'ai\b/g, 'g')
    .replace(/\bc'est\b/g, 'c')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/=/g, ' = ')
    .replace(/[^a-z0-9=]+/g, ' ')
    .replace(/\b((?:[a-h][1-8])+)\b/g, (m) => m.match(/../g).join(' '))
    .replace(/\b([a-h])?x([a-h][1-8])\b/g, '$1 x $2')
    .trim().split(/\s+/).filter(Boolean);
}

function analyse(text) {
  const out = { squares: [], piece: null, victim: null, promotion: null, capture: false, hint: null };
  const san = text.trim().match(/^([RDTFC])([a-h])?([1-8])?(x)?([a-h][1-8])[+#]?$/);
  if (san) {
    return { ...out, piece: FRENCH_SAN[san[1]], hint: san[2] || null, rankHint: san[3], capture: Boolean(san[4]), squares: [san[5]] };
  }
  const tokens = tokenize(text);
  let promoting = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^[a-h][1-8]$/.test(t)) { out.squares.push(t); continue; }
    if (files.has(t) && ranks.has(tokens[i + 1])) {
      out.squares.push(files.get(t) + ranks.get(tokens[i + 1]));
      i++;
    } else if (CAPTURE.has(t)) out.capture = true;
    else if (PROMOTE.has(t)) promoting = true;
    else if (pieces.has(t)) {
      const p = pieces.get(t);
      if (promoting) out.promotion = p;
      else if (out.capture && !out.squares.length) out.victim = p;
      else if (out.squares.length) out.promotion = p;
      else out.piece ??= p;
    } else if (/^[a-h]$/.test(t)) out.hint = t;
  }
  return out;
}

const CASTLE = /\b(roque|roques|roc|rock|rok|croc)\b|^\s*[o0]-[o0](-[o0])?\s*$/i;

function castle(text, legal) {
  const options = legal.filter((m) => m.san.startsWith('O-O'));
  if (!options.length) return { status: 'illegal', reason: 'Le roque n’est pas possible pour l’instant.' };
  const long = /\bgrand|\blong|\bdame|[o0]-[o0]-[o0]/i.test(text);
  const short = /\bpetit|\bcourt|^\s*[o0]-[o0]\s*$/i.test(text);
  if (long || short) {
    const move = options.find((m) => m.san.startsWith('O-O-O') === long);
    return move ? { status: 'move', move } : { status: 'illegal', reason: `Le ${long ? 'grand' : 'petit'} roque n’est pas possible.` };
  }
  return options.length === 1 ? { status: 'move', move: options[0] } : { status: 'ambiguous', moves: options };
}

/**
 * legal : coups légaux au format détaillé de chess.js.
 * Renvoie { status: 'move', move, askPromotion? } | { status: 'ambiguous', moves } | { status: 'illegal', reason } | { status: 'none' }
 */
export function parseMove(text, legal) {
  if (CASTLE.test(text)) return castle(text, legal);
  const a = analyse(text);
  if (!a.squares.length && !a.victim) return { status: 'none' };

  const to = a.squares.at(-1);
  const from = a.squares.length > 1 ? a.squares.at(-2) : null;
  let found = legal;
  if (to) found = found.filter((m) => m.to === to);
  if (from) found = found.filter((m) => m.from === from);
  if (a.piece) found = found.filter((m) => m.piece === a.piece);
  if (a.capture && found.some((m) => m.captured)) found = found.filter((m) => m.captured);
  if (a.victim) found = found.filter((m) => m.captured === a.victim);

  // Indices facultatifs : ignorés s'ils éliminent tout (« a » peut n'être qu'un « à » mal transcrit).
  const narrow = (test) => { const kept = found.filter(test); if (kept.length) found = kept; };
  if (a.hint) narrow((m) => m.from[0] === a.hint);
  if (a.rankHint) narrow((m) => m.from[1] === a.rankHint);
  if (!a.piece && !from && !a.capture) narrow((m) => m.piece === 'p');

  if (!found.length) {
    const who = a.piece ? `Aucun coup légal : ${PIECE_NAMES[a.piece]}` : 'Aucun coup légal';
    return { status: 'illegal', reason: to ? `${who} en ${to}.` : `${who}.` };
  }
  const origins = new Set(found.map((m) => m.from + m.to));
  if (origins.size > 1) return { status: 'ambiguous', moves: found };
  if (found[0].promotion) {
    const chosen = found.find((m) => m.promotion === a.promotion);
    return chosen ? { status: 'move', move: chosen } : { status: 'move', move: found[0], askPromotion: true };
  }
  return { status: 'move', move: found[0] };
}

/** La reconnaissance propose plusieurs transcriptions : garde la plus exploitable. */
export function parseAlternatives(texts, legal) {
  const order = ['move', 'ambiguous', 'illegal', 'none'];
  let best = { status: 'none', text: texts[0] || '' };
  for (const text of texts) {
    const r = { ...parseMove(text, legal), text };
    if (order.indexOf(r.status) < order.indexOf(best.status)) best = r;
    if (best.status === 'move') break;
  }
  return best;
}

/** « cavalier prend f6 », « petit roque », « dame h5, échec »… */
export function describeMove(m) {
  let s;
  if (m.san.startsWith('O-O-O')) s = 'grand roque';
  else if (m.san.startsWith('O-O')) s = 'petit roque';
  else s = `${PIECE_NAMES[m.piece]} ${m.captured ? 'prend ' : ''}${m.to}`;
  if (m.promotion) s += `, promotion ${PIECE_NAMES[m.promotion]}`;
  if (m.san.endsWith('#')) s += ', échec et mat';
  else if (m.san.endsWith('+')) s += ', échec';
  return s;
}

/** Notation française : Cxf6, Dh5+… */
export const frenchSan = (san) => san.replace(/[KQRBN]/g, (l) => ({ K: 'R', Q: 'D', R: 'T', B: 'F', N: 'C' })[l]);
