import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from '../vendor/three.js';
import { pieceGeometry, HEIGHT } from '../js/pieces.js';
import { shatter } from '../js/shatter.js';

function volume(g) {
  const p = g.attributes.position.array;
  let v = 0;
  for (let i = 0; i < p.length; i += 9) {
    v += (p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) - p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6])
      + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6])) / 6;
  }
  return v;
}

for (const type of 'prnbqk') {
  test(`la pièce ${type} se brise sans perdre de matière`, () => {
    const g = pieceGeometry(type);
    g.computeBoundingBox();
    assert.ok(Math.abs(g.boundingBox.max.y - HEIGHT[type]) < 0.06, `hauteur ${g.boundingBox.max.y}`);
    const parts = shatter(g, [{ normal: new Vector3(0.4, 1, 0).normalize(), point: new Vector3(0, HEIGHT[type] * 0.55, 0) }], 16);
    assert.ok(parts.length >= 14);
    assert.ok(parts.some((p) => p.upper) && parts.some((p) => !p.upper));
    const total = parts.reduce((s, p) => s + volume(p.geometry), 0);
    assert.ok(Math.abs(total - volume(g)) < volume(g) * 0.01, `${total} / ${volume(g)}`);
  });
}
