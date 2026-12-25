// Relie l'interface, la scène, la voix et la liaison en ligne.
import { Chess } from '../vendor/chess.js';
import { Sound } from './audio.js';
import { Gallery } from './gallery.js';
import { Match, other, reconcile } from './match.js';
import { Link, makeCode, validCode } from './net.js';
import { describeMove, frenchSan, parseAlternatives, parseMove } from './parser.js';
import { Stage } from './stage.js';
import * as store from './store.js';
import { Voice } from './voice.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const settings = { sound: true, speak: true, camera: !calm, turn: true, ...store.read('settings', {}) };

const sound = new Sound();
let stage;
let gallery;

const game = {
  mode: 'home', // 'home' | 'local' | 'online' | 'gallery'
  match: null,
  me: null, // ma couleur en ligne ; null sur un écran partagé
  role: null,
  code: null,
  link: null,
  restoring: false,
  offered: null, // 'draw' ou 'rematch', en attente de réponse
  selected: null,
  queue: [],
  running: false,
  epoch: 0,
  endShown: false,
};

const clientId = store.read('client') || store.write('client', makeCode());

// ---------- Déroulement ----------

const myTurn = () => Boolean(game.match) && !game.match.finished && !game.running && (game.mode === 'local' || (game.mode === 'online' && game.match.turn === game.me));
const legalMoves = (square) => game.match.chess.moves({ verbose: true, ...(square && { square }) });

/** Camp affiché en bas : le mien en ligne ; sur un même écran, celui du joueur dont c'est le tour. */
const viewSide = () => game.me || (settings.turn && !game.match.result ? game.match.turn : stage.orientation);

function save() {
  if (!game.match) return;
  const state = { ...game.match.serialize(), done: game.match.finished };
  if (game.mode === 'local') store.saveLocal(state);
  if (game.mode === 'online') store.saveGame(game.code, { role: game.role, state });
}

const sendState = (force = false) => game.link?.send({ t: 'state', s: game.match.serialize(), force });

/** Installe une partie et affiche sa position sans animation. */
function setMatch(match) {
  game.match = match;
  if (game.mode === 'online') game.me = game.role === 'host' ? match.hostColor : other(match.hostColor);
  game.offered = null;
  game.endShown = false;
  cancelPending();
  stage.setOrientation(viewSide());
  snap();
  save();
}

function snap() {
  game.epoch++;
  game.queue = [];
  game.running = false;
  game.selected = null;
  stage.setPosition(game.match.chess.board());
  refresh();
  showEnd();
}

function commit(move) {
  let played;
  try { played = game.match.play({ from: move.from, to: move.to, promotion: move.promotion }); } catch { return; }
  game.selected = null;
  if (game.offered === 'draw') game.offered = null;
  save();
  if (game.mode === 'online') sendState();
  animate(played);
}

function animate(move) {
  game.queue.push(move);
  pump();
}

async function pump() {
  if (game.running) return;
  game.running = true;
  const { epoch } = game;
  while (game.queue.length) {
    if (game.queue.length > 2) { snap(); return; } // retour après une longue absence : inutile de tout rejouer
    refresh();
    await stage.animateMove(game.queue[0]);
    if (epoch !== game.epoch) return;
    game.queue.shift();
  }
  stage.clock.speed = 1;
  if (viewSide() !== stage.orientation) {
    if (calm) stage.setOrientation(viewSide()); else await stage.turnTo(viewSide());
    if (epoch !== game.epoch) return;
  }
  game.running = false;
  if (game.match.chess.isCheck() && !game.match.finished) sound.check();
  refresh();
  showEnd();
}

async function tryMove(candidates) {
  if (candidates[0].promotion && candidates.length > 1) {
    const { epoch } = game;
    const choice = await askPromotion();
    if (!choice || epoch !== game.epoch || !myTurn()) { refresh(); return; }
    commit(candidates.find((m) => m.promotion === choice));
  } else commit(candidates[0]);
}

function onTap({ piece, square }) {
  if (game.mode === 'gallery') { if (stage.clock.busy) stage.clock.speed = 4; return; }
  if (game.mode === 'home' || !game.match) return;
  if (game.running) { stage.clock.speed = 4; return; } // toucher pendant un combat l'accélère
  if (!myTurn()) return;
  cancelPending();
  const own = (sq) => sq && game.match.chess.get(sq)?.color === game.match.turn;
  if (game.selected) {
    const moves = legalMoves(game.selected);
    const target = [piece, square].find((sq) => sq && moves.some((m) => m.to === sq));
    if (target) { tryMove(moves.filter((m) => m.to === target)); return; }
  }
  const pick = own(piece) ? piece : own(square) ? square : null;
  game.selected = pick === game.selected ? null : pick;
  refresh();
}

// ---------- Affichage ----------

const COLOR = { w: 'blancs', b: 'noirs' };
const GLYPH = { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const VALUE = { q: 9, r: 5, b: 3, n: 3, p: 1 };

function refresh(options = {}) {
  const { match } = game;
  if (!match || game.mode === 'home') return;
  const history = match.chess.history({ verbose: true });
  const settled = !game.queue.length;
  const last = history.at(-1);
  const king = settled && match.chess.isCheck()
    ? match.chess.board().flat().find((c) => c?.type === 'k' && c.color === match.turn).square : null;
  const targets = options.targets
    || (game.selected ? [...new Map(legalMoves(game.selected).map((m) => [m.to, { sq: m.to, capture: Boolean(m.captured) }])).values()] : []);
  stage.mark({ selected: game.selected, targets, last: last ? [last.from, last.to] : [], check: king });

  const online = game.mode === 'online';
  let status;
  if (match.result) status = endText(match.result).title;
  else if (!online) status = `Aux ${COLOR[match.turn]} de jouer`;
  else status = match.turn === game.me ? 'À vous de jouer' : 'Votre adversaire réfléchit…';
  if (king && !match.finished) status = `Échec ! ${status}`;
  $('status').textContent = status;
  $('opponent').textContent = online ? `Adversaire (${COLOR[other(game.me)]})` : 'Partie locale';

  const items = [];
  for (let i = 0; i < history.length; i += 2) {
    const li = document.createElement('li');
    li.textContent = `${i / 2 + 1}. ${frenchSan(history[i].san)} ${history[i + 1] ? frenchSan(history[i + 1].san) : ''}`;
    items.push(li);
  }
  $('moves').replaceChildren(...items);
  $('moves').scrollLeft = $('moves').scrollWidth;

  const bottom = game.me || stage.orientation;
  const shown = settled ? history : history.slice(0, -game.queue.length);
  drawTaken($('taken-bottom'), shown, bottom);
  drawTaken($('taken-top'), shown, other(bottom));

  $('mic').disabled = !Voice.supported || (!myTurn() && !voice.listening);
  $('typed').querySelector('button').disabled = !myTurn();
  $('menu-share').hidden = !online;
  $('row-turn').hidden = online;
  $('menu-draw').hidden = $('menu-resign').hidden = match.finished;
  $('menu-draw').textContent = online ? 'Proposer la nulle' : 'Déclarer la nulle';
  $('menu-draw').disabled = online && !game.link?.live;
}

function drawTaken(el, history, by) {
  const taken = history.filter((m) => m.color === by && m.captured).map((m) => m.captured)
    .sort((a, b) => VALUE[b] - VALUE[a] || (a < b ? 1 : -1));
  const score = (color) => history.filter((m) => m.color === color)
    .reduce((n, m) => n + (m.captured ? VALUE[m.captured] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0), 0);
  const lead = score(by) - score(other(by));
  el.replaceChildren(...taken.map((t) => {
    const i = document.createElement('i');
    i.className = other(by);
    i.textContent = GLYPH[t];
    return i;
  }));
  if (lead > 0) {
    const b = document.createElement('b');
    b.textContent = `+${lead}`;
    el.append(b);
  }
}

const REASON = {
  mat: 'Échec et mat.', abandon: 'Par abandon.', accord: 'D’un commun accord.', pat: 'Pat : plus aucun coup possible.',
  repetition: 'Trois fois la même position.', materiel: 'Plus assez de pièces pour mater.', cinquante: 'Cinquante coups sans prise ni pion joué.',
};
function endText({ winner, reason }) {
  let title = 'Partie nulle';
  if (winner && game.me) title = winner === game.me ? 'Victoire !' : 'Défaite';
  else if (winner) title = `Les ${COLOR[winner]} gagnent`;
  return { title, text: REASON[reason] };
}

async function showEnd() {
  if (game.endShown || !game.match?.result || game.queue.length) return;
  game.endShown = true;
  const { title, text } = endText(game.match.result);
  if (await ask(title, text, game.mode === 'online' ? 'Demander une revanche' : 'Rejouer', 'Voir l’échiquier')) rematch();
}

function rematch() {
  if (game.mode === 'local') { setMatch(game.match.next()); return; }
  if (!game.link?.send({ t: 'offer', k: 'rematch', round: game.match.round })) {
    note('Votre adversaire n’est pas connecté.');
    game.endShown = false;
    return;
  }
  game.offered = 'rematch';
  note('Revanche demandée…');
}

// ---------- Messages et fenêtres ----------

let noteTimer;
function note(text, ms = 5000) {
  clearTimeout(noteTimer);
  $('heard').hidden = !text;
  $('heard').classList.remove('wait');
  $('cancel').hidden = true;
  $('heard-text').textContent = text || '';
  if (text && ms) noteTimer = setTimeout(() => { $('heard').hidden = true; }, ms);
}

let answer = null;
/** Question à deux réponses : true, false, ou null si elle est remplacée par une autre. */
function ask(title, text, yes, no) {
  answer?.(null);
  $('ask-title').textContent = title;
  $('ask-text').textContent = text;
  $('ask-yes').textContent = yes;
  $('ask-no').textContent = no;
  for (const d of document.querySelectorAll('dialog[open]')) if (d.id !== 'ask') d.close();
  if (!$('ask').open) $('ask').showModal();
  return new Promise((resolve) => {
    answer = (value) => {
      answer = null;
      if (value !== null) $('ask').close();
      resolve(value);
    };
  });
}
$('ask-yes').onclick = () => answer?.(true);
$('ask-no').onclick = () => answer?.(false);
$('ask').addEventListener('cancel', (e) => { e.preventDefault(); answer?.(false); });

function askPromotion() {
  const d = $('promotion');
  d.returnValue = '';
  d.showModal();
  return new Promise((resolve) => {
    d.onclick = (e) => { if (e.target.value) d.close(e.target.value); };
    d.onclose = () => resolve(d.returnValue || null);
  });
}

for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();

// ---------- Voix et saisie ----------

let pending = null;
function cancelPending() {
  if (!pending) return;
  clearTimeout(pending);
  pending = null;
  note('');
}
$('cancel').onclick = () => { cancelPending(); note('Coup annulé.', 2000); refresh(); };

const capital = (s) => s[0].toUpperCase() + s.slice(1);

function understand(texts, spoken) {
  if (!myTurn()) { note('Ce n’est pas à vous de jouer.'); return false; }
  const legal = legalMoves();
  const r = spoken ? parseAlternatives(texts, legal) : { ...parseMove(texts[0], legal), text: texts[0] };
  const heard = `« ${r.text} »`;
  if (r.status === 'move') {
    const options = r.askPromotion ? legal.filter((m) => m.from === r.move.from && m.to === r.move.to) : [r.move];
    if (!spoken) { tryMove(options); return true; }
    // Une voix peut être mal comprise : court délai pour annuler avant de jouer.
    note(capital(describeMove(r.askPromotion ? { ...r.move, promotion: null } : r.move)), 0);
    $('heard').classList.add('wait');
    $('cancel').hidden = false;
    game.selected = r.move.from;
    refresh({ targets: [{ sq: r.move.to, capture: Boolean(r.move.captured) }] });
    pending = setTimeout(() => { pending = null; note(''); if (myTurn()) tryMove(options); }, 1700);
    return true;
  }
  if (r.status === 'ambiguous') {
    const list = [...new Set(r.moves.map((m) => frenchSan(m.san)))];
    note(`Plusieurs coups possibles : ${list.slice(0, 4).join(', ')}. Précisez, par exemple « ${example(r.moves[0])} ».`, 9000);
    game.selected = null;
    refresh({ targets: [...new Set(r.moves.map((m) => m.from))].map((sq) => ({ sq })) });
  } else if (r.status === 'illegal') note(`${heard} : ${r.reason}`, 7000);
  else note(`Je n’ai pas compris ${heard}. Essayez « cavalier f3 ».`, 7000);
  return false;
}
const example = (m) => (m.san.startsWith('O-O') ? 'petit roque' : `${m.from} ${m.to}`);

const voice = new Voice({
  onInterim: (text) => note(text, 0),
  onResult: (texts) => understand(texts, true),
  onError: (text) => note(text, 9000),
  onEnd: () => {
    $('mic').setAttribute('aria-pressed', 'false');
    $('mic-label').textContent = 'Dire un coup';
    stage.showNames(false);
    note('');
    refresh();
  },
});

$('mic').onclick = () => {
  if (voice.listening) { voice.stop(); return; }
  cancelPending();
  voice.start();
  if (!voice.listening) return;
  $('mic').setAttribute('aria-pressed', 'true');
  $('mic-label').textContent = 'Je vous écoute…';
  stage.showNames(true);
};
if (!Voice.supported) $('mic-label').textContent = 'Voix indisponible ici';

$('keyboard').onclick = () => {
  const open = $('typed').hidden;
  $('typed').hidden = !open;
  $('keyboard').setAttribute('aria-expanded', open);
  if (open) $('typed-input').focus();
};
$('typed').onsubmit = (e) => {
  e.preventDefault();
  const text = $('typed-input').value.trim();
  if (text && understand([text], false)) { $('typed-input').value = ''; note(''); }
};
$('recenter').onclick = () => { if (!stage.inCombat) stage.frameBoard(); };

// ---------- En ligne ----------

const LINK_TEXT = {
  connecting: 'Connexion…', waiting: 'En attente de l’adversaire', connected: 'Connecté', offline: 'Hors ligne, nouvelle tentative…',
  busy: 'Partie déjà ouverte ailleurs', unsupported: 'Navigateur incompatible',
};

function onLinkStatus(state) {
  $('link').dataset.state = state;
  $('link').textContent = LINK_TEXT[state];
  $('share-state').textContent = state === 'waiting' ? 'En attente de votre ami…' : LINK_TEXT[state];
  if (state === 'connected') {
    if ($('share').open) $('share').close();
    sound.notify();
    if (game.match) sendState();
  }
  if (state === 'busy' && game.role === 'guest') note('Quelqu’un joue déjà cette partie avec ce lien.', 0);
  if (state !== 'connected' && game.offered) { game.offered = null; note(''); }
  refresh();
}

function onLinkMessage(m) {
  if (m.t === 'state') onRemoteState(m);
  else if (m.t === 'offer') onOffer(m);
  else if (m.t === 'decline') { game.offered = null; note(m.k === 'draw' ? 'Nulle refusée.' : 'Revanche refusée.'); }
}

function onRemoteState({ s, force }) {
  const remote = Match.parse(s);
  if (!remote) return;
  if (force && game.role === 'guest') { setMatch(remote); return; }
  const r = reconcile(game.match, remote, { me: game.me, restoring: game.restoring, drawOffered: game.offered === 'draw' });
  game.restoring = false;
  if (r.kind === 'same') return;
  if (r.kind === 'behind') { sendState(); return; }
  if (r.kind === 'conflict') { sendState(game.role === 'host'); return; } // en cas de désaccord, l'hôte fait foi
  if (r.kind === 'replace') {
    answer?.(false);
    setMatch(remote);
    note(`Vous jouez les ${COLOR[game.me]}.`);
    return;
  }
  cancelPending();
  game.selected = null;
  for (const move of r.moves) {
    const played = game.match.play(move);
    if (played.color !== game.me && r.moves.length === 1) voice.say(describeMove(played));
    animate(played);
  }
  if (r.over) {
    game.match.over = r.over;
    game.offered = null;
    refresh();
    showEnd();
  }
  save();
  if (JSON.stringify(game.match.serialize()) !== JSON.stringify(remote.serialize())) sendState();
}

async function onOffer({ k, round, ply }) {
  if (!game.match || round !== game.match.round) return;
  if (k === 'draw') {
    if (game.match.finished || ply !== game.match.moves.length) return;
    sound.notify();
    const yes = await ask('Nulle ?', 'Votre adversaire propose la partie nulle.', 'Accepter', 'Continuer à jouer');
    if (yes && !game.match.finished && ply === game.match.moves.length) {
      game.match.over = { type: 'draw' };
      save(); sendState(); refresh(); showEnd();
    } else if (yes === false) game.link?.send({ t: 'decline', k });
  }
  if (k === 'rematch' && game.match.finished) {
    if (game.offered === 'rematch') { startRematch(); return; }
    sound.notify();
    game.endShown = true;
    const yes = await ask('Revanche ?', 'Votre adversaire veut rejouer, en changeant de couleur.', 'Accepter', 'Non merci');
    if (yes && round === game.match.round) startRematch();
    else if (yes === false) game.link?.send({ t: 'decline', k });
  }
}

function startRematch() {
  answer?.(false);
  setMatch(game.match.next());
  sendState();
  note(`Vous jouez les ${COLOR[game.me]}.`);
}

function openOnline(role, code, match) {
  leave();
  Object.assign(game, { mode: 'online', role, code, me: match ? null : 'b', restoring: role === 'guest' });
  if (location.hash !== `#${code}`) history.replaceState(null, '', `${location.pathname}${location.search}#${code}`);
  showScreen('game');
  if (match) setMatch(match);
  else {
    stage.setPosition(new Chess().board());
    stage.setOrientation('w');
    stage.mark();
    $('opponent').textContent = 'Adversaire';
    $('status').textContent = 'On rejoint la partie…';
    $('moves').replaceChildren();
    $('taken-top').replaceChildren();
    $('taken-bottom').replaceChildren();
    $('mic').disabled = true;
  }
  game.link = new Link({ role, code, clientId, onStatus: onLinkStatus, onMessage: onLinkMessage });
  game.link.start();
}

const inviteUrl = () => `${location.origin}${location.pathname}${location.search}#${game.code}`;
function openShare() {
  $('share-link').textContent = inviteUrl().replace(/^https?:\/\//, '');
  $('share-send').hidden = !navigator.share;
  $('share').showModal();
}
$('share-send').onclick = () => navigator.share({ title: 'Échecs voix', text: 'Je t’attends pour une partie d’échecs :', url: inviteUrl() }).catch(() => {});
$('share-copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(inviteUrl());
    $('share-copy').textContent = 'Lien copié';
  } catch { $('share-copy').textContent = 'Copie impossible : sélectionnez le lien'; }
  setTimeout(() => { $('share-copy').textContent = 'Copier le lien'; }, 2500);
};

// ---------- Accueil et menu ----------

function leave() {
  gallery.close();
  game.link?.stop();
  voice.stop();
  cancelPending();
  answer?.(false);
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  Object.assign(game, { link: null, match: null, me: null, role: null, code: null, offered: null, selected: null, queue: [], running: false, endShown: false });
  game.epoch++;
  $('link').textContent = '';
  note('');
}

function showScreen(name) {
  document.body.dataset.screen = name;
  sound.enabled = name !== 'home' && settings.sound;
  stage.setDemo(name === 'home' && !calm);
  layout();
}

function layout() {
  if (document.body.dataset.screen === 'home') {
    // Sur téléphone, l'échiquier occupe l'espace laissé libre au-dessus du titre.
    const title = document.querySelector('#home h1').getBoundingClientRect().top;
    stage.setMargins(0, innerWidth < 800 && innerHeight > innerWidth ? Math.round(innerHeight - title - 6) : 0);
  } else if (document.body.dataset.screen === 'gallery' && innerHeight > 520) {
    stage.setMargins($('gallery-top').offsetHeight, $('gallery-bottom').offsetHeight);
  } else if (innerHeight <= 520 && innerWidth > innerHeight) stage.setMargins(0, 0);
  else {
    // Les messages et la saisie passent par-dessus la scène : l'échiquier ne doit pas bouger quand ils s'affichent.
    const extra = [$('heard'), $('typed')].reduce((h, el) => h + (el.offsetHeight ? el.offsetHeight + 7 : 0), 0);
    stage.setMargins($('top').offsetHeight, Math.round(($('bottom').offsetHeight - extra) / 4) * 4);
  }
}

function home() {
  leave();
  game.mode = 'home';
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const last = store.latest();
  $('resume').hidden = !last;
  $('resume').onclick = () => {
    if (last.code) openOnline(last.role, last.code, Match.parse(last.state));
    else startLocal(Match.parse(last.state));
  };
  $('invite').classList.toggle('primary', !last);
  stage.setOrientation('w');
  stage.mark();
  showScreen('home');
  demo();
}

/** Derrière l'accueil : la « partie de l'Opéra » (Morphy, 1858) tourne en boucle. */
async function demo() {
  const { epoch } = game;
  const opera = 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#'.split(' ');
  for (;;) {
    const chess = new Chess();
    opera.slice(0, 6).forEach((san) => chess.move(san));
    stage.setPosition(chess.board());
    if (calm) return;
    await stage.clock.wait(1.2);
    for (const san of opera.slice(6)) {
      if (epoch !== game.epoch) return;
      await stage.animateMove(chess.move(san));
      await stage.clock.wait(0.5);
    }
    await stage.clock.wait(3);
    if (epoch !== game.epoch) return;
  }
}

function startLocal(match = null) {
  leave();
  game.mode = 'local';
  stage.setOrientation('w');
  showScreen('game');
  setMatch(match || new Match());
}

function openGallery() {
  leave();
  game.mode = 'gallery';
  showScreen('gallery');
  gallery.open();
}

$('gallery-open').onclick = openGallery;
$('gallery-close').onclick = home;
$('local').onclick = () => startLocal();
$('invite').onclick = () => {
  const choice = document.querySelector('[name=color]:checked').value;
  const hostColor = choice === '?' ? (Math.random() < 0.5 ? 'w' : 'b') : choice;
  openOnline('host', makeCode(), new Match({ hostColor }));
  openShare();
};
$('menu-open').onclick = () => { refresh(); $('menu').showModal(); };
$('menu-share').onclick = () => { $('menu').close(); openShare(); };
$('menu-home').onclick = home;
$('menu-draw').onclick = () => {
  $('menu').close();
  if (game.mode === 'local') { game.match.over = { type: 'draw' }; save(); refresh(); showEnd(); return; }
  if (game.link?.send({ t: 'offer', k: 'draw', round: game.match.round, ply: game.match.moves.length })) {
    game.offered = 'draw';
    note('Nulle proposée…');
  } else note('Votre adversaire n’est pas connecté.');
};
$('menu-resign').onclick = async () => {
  const { epoch } = game;
  if (!await ask('Abandonner ?', 'La partie sera perdue pour vous.', 'Abandonner', 'Continuer à jouer')) return;
  if (epoch !== game.epoch || !game.match || game.match.finished) return;
  game.match.over = { type: 'resign', by: game.me || game.match.turn };
  save();
  if (game.mode === 'online') sendState();
  refresh();
  showEnd();
};

function applySettings() {
  sound.enabled = game.mode !== 'home' && settings.sound;
  voice.speak = settings.speak;
  stage.cinematic = settings.camera;
  store.write('settings', settings);
}
for (const key of ['sound', 'speak', 'camera', 'turn']) {
  const box = $(`opt-${key}`);
  box.checked = settings[key];
  box.onchange = () => { settings[key] = box.checked; applySettings(); };
}

// ---------- Démarrage ----------

function route() {
  const code = location.hash.slice(1);
  if (!validCode(code)) { home(); return; }
  if (game.mode === 'online' && game.code === code) return;
  const saved = store.loadGame(code);
  const match = saved && Match.parse(saved.state);
  openOnline(saved?.role === 'host' && match ? 'host' : 'guest', code, match);
}

async function boot() {
  window.started = true;
  sessionStorage.removeItem('echecs-voix:refreshed');
  await Promise.race([document.fonts.load('700 50px "Alegreya Sans"'), new Promise((r) => { setTimeout(r, 1500); })]);
  try {
    stage = new Stage($('scene'), sound);
  } catch (e) {
    console.error(e);
    document.querySelector('.lead').textContent = 'L’affichage 3D (WebGL) est désactivé sur ce navigateur.';
    document.querySelector('#home .actions').hidden = true;
    return;
  }
  gallery = new Gallery($('gallery'), stage);
  stage.onTap = onTap;
  window.addEventListener('pointerdown', () => { sound.unlock(); voice.prime(); }, { capture: true });
  window.addEventListener('resize', layout);
  new ResizeObserver(layout).observe($('bottom'));
  window.addEventListener('hashchange', route);
  applySettings();
  route();
}
boot();
