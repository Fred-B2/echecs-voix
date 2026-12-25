import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../vendor/chess.js';
import { parseMove, parseAlternatives, describeMove, frenchSan } from '../js/parser.js';

const at = (fen) => new Chess(fen).moves({ verbose: true });
const start = at();
const san = (text, legal = start) => {
  const r = parseMove(text, legal);
  return r.status === 'move' ? r.move.san : r.status;
};

test('coups simples et transcriptions approximatives', () => {
  for (const [said, expected] of [
    ['cavalier f3', 'Nf3'], ['Cavalier en F3', 'Nf3'], ['cavalier f trois', 'Nf3'], ['chevalier effe 3', 'Nf3'],
    ['pion e4', 'e4'], ['E 4', 'e4'], ['e quatre', 'e4'], ['œufs 4', 'e4'], ['eux quatre', 'e4'], ['des 4', 'd4'],
    ["pion d'e2 à e4", 'e4'], ['e2 e4', 'e4'], ['e2e4', 'e4'], ['de g1 à f3', 'Nf3'], ["j'ai 3", 'g3'], ['hache 4', 'h4'],
    ['Cf3', 'Nf3'], ['cavalier à f3', 'Nf3'], ['cavalier a f3', 'Nf3'], ['cavalier a 3', 'Na3'], ['Cf6', 'illegal'],
    ['bonjour', 'none'], ['', 'none'],
  ]) assert.equal(san(said), expected, said);
});

test('prises', () => {
  const legal = at('rnbqkbnr/ppp1pppp/8/3p4/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 1');
  assert.equal(san('pion prend d5', legal), 'exd5');
  assert.equal(san('cavalier prend pion', legal), 'Nxd5');
  assert.equal(san('cavalier mange des 5', legal), 'Nxd5');
  assert.equal(san('exd5', legal), 'exd5');
  assert.equal(san('Cxd5', legal), 'Nxd5');
  assert.equal(parseMove('prend le pion', legal).status, 'ambiguous');
});

test('ambiguïté levée par la colonne', () => {
  const legal = at('4k3/8/8/8/8/8/4K3/R6R w - - 0 1');
  assert.equal(parseMove('tour d1', legal).status, 'ambiguous');
  assert.equal(san('tour h en d1', legal), 'Rhd1');
  assert.equal(san('tour a1 d1', legal), 'Rad1');
});

test('roque', () => {
  const legal = at('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.equal(san('petit roque', legal), 'O-O');
  assert.equal(san('grand rock', legal), 'O-O-O');
  assert.equal(san('O-O', legal), 'O-O');
  assert.equal(san('O-O-O', legal), 'O-O-O');
  assert.equal(san('roque', legal), 'ambiguous');
  assert.equal(san('petit roque'), 'illegal');
});

test('promotion', () => {
  const legal = at('8/4P1k1/8/8/8/8/6K1/8 w - - 0 1');
  assert.equal(parseMove('e8', legal).askPromotion, true);
  assert.equal(san('pion e8 dame', legal), 'e8=Q');
  assert.equal(san('e8 promotion cavalier', legal), 'e8=N+');
});

test('plusieurs transcriptions et description', () => {
  const r = parseAlternatives(['cavalier est fait', 'cavalier f3'], start);
  assert.equal(r.move.san, 'Nf3');
  assert.equal(describeMove(r.move), 'cavalier f3');
  assert.equal(frenchSan('Rbxd1=Q+'), 'Tbxd1=D+');
});
