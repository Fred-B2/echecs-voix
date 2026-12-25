import test from 'node:test';
import assert from 'node:assert/strict';
import { Match, reconcile } from '../js/match.js';

const m = (moves = [], extra = {}) => new Match({ moves, ...extra });

test('un coup adverse arrive', () => {
  const r = reconcile(m(['e2e4']), m(['e2e4', 'e7e5']), { me: 'w' });
  assert.equal(r.kind, 'moves');
  assert.equal(r.moves[0].to, 'e5');
});
test('l’adversaire ne peut pas jouer à ma place', () => {
  assert.equal(reconcile(m(), m(['e2e4']), { me: 'w' }).kind, 'conflict');
  assert.equal(reconcile(m(), m(['e2e4']), { me: 'w', restoring: true }).kind, 'moves');
});
test('historique divergent, retard, égalité', () => {
  assert.equal(reconcile(m(['e2e4']), m(['d2d4']), { me: 'b' }).kind, 'conflict');
  assert.equal(reconcile(m(['e2e4', 'e7e5']), m(['e2e4']), { me: 'b' }).kind, 'behind');
  assert.equal(reconcile(m(['e2e4']), m(['e2e4']), { me: 'b' }).kind, 'same');
});
test('nulle et abandon', () => {
  const draw = m([], { over: { type: 'draw' } });
  assert.equal(reconcile(m(), draw, { me: 'w' }).kind, 'conflict');
  assert.equal(reconcile(m(), draw, { me: 'w', drawOffered: true }).kind, 'moves');
  assert.equal(reconcile(m(), m([], { over: { type: 'resign', by: 'w' } }), { me: 'w' }).kind, 'conflict');
  assert.equal(reconcile(m(), m([], { over: { type: 'resign', by: 'b' } }), { me: 'w' }).kind, 'moves');
});
test('revanche seulement après la fin', () => {
  assert.equal(reconcile(m(), m().next(), { me: 'w' }).kind, 'conflict');
  const done = m([], { over: { type: 'draw' } });
  assert.equal(reconcile(done, done.next(), { me: 'w' }).kind, 'replace');
  assert.equal(done.next().hostColor, 'b');
});
test('états invalides rejetés', () => {
  assert.equal(Match.parse({ round: 1, hostColor: 'w', moves: ['e2e5'] }), null);
  assert.equal(Match.parse({ round: 1, hostColor: 'w', moves: 'x' }), null);
  assert.equal(Match.parse(null), null);
  assert.deepEqual(Match.parse(m(['e2e4']).serialize()).moves, ['e2e4']);
});
test('mat du berger', () => {
  const g = m(['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7']);
  assert.deepEqual(g.result, { winner: 'w', reason: 'mat' });
});
