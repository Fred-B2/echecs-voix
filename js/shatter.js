// Brise une pièce en vrais morceaux pleins : le maillage est découpé par des plans successifs et chaque coupe est rebouchée.
import { BufferAttribute, BufferGeometry, Vector3 } from '../vendor/three.js';

const INSIDE = 2;

// Un triangle = 18 nombres : trois sommets (position puis normale).
function toTriangles(geometry) {
  const p = geometry.attributes.position.array;
  const n = geometry.attributes.normal.array;
  const tris = [];
  for (const g of geometry.groups) {
    for (let i = g.start; i < g.start + g.count; i += 3) {
      const v = [];
      for (let k = i; k < i + 3; k++) v.push([p[k * 3], p[k * 3 + 1], p[k * 3 + 2], n[k * 3], n[k * 3 + 1], n[k * 3 + 2]]);
      tris.push({ v, mat: g.materialIndex });
    }
  }
  return tris;
}

const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

/** Sépare des triangles par le plan n·x = d ; renvoie [côté positif, côté négatif], bouchés. */
export function slice(tris, n, d) {
  const sides = [[], []];
  const cuts = [];
  const dist = (v) => v[0] * n.x + v[1] * n.y + v[2] * n.z - d;
  for (const t of tris) {
    const ds = t.v.map(dist);
    const pos = ds.map((x) => x >= 0);
    if (pos[0] && pos[1] && pos[2]) { sides[0].push(t); continue; }
    if (!pos[0] && !pos[1] && !pos[2]) { sides[1].push(t); continue; }
    const polys = [[], []];
    const cut = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      polys[pos[i] ? 0 : 1].push(t.v[i]);
      if (pos[i] !== pos[j]) {
        const x = mix(t.v[i], t.v[j], ds[i] / (ds[i] - ds[j]));
        polys[0].push(x);
        polys[1].push(x);
        cut.push({ x, leaving: pos[i] });
      }
    }
    polys.forEach((poly, s) => {
      for (let i = 1; i < poly.length - 1; i++) sides[s].push({ v: [poly[0], poly[i], poly[i + 1]], mat: t.mat });
    });
    // Sur le contour positif, l'arête créée va du point de sortie au point d'entrée.
    const out = cut.find((c) => c.leaving);
    const back = cut.find((c) => !c.leaving);
    cuts.push([out.x, back.x]);
  }
  if (cuts.length) {
    const c = [0, 0, 0];
    for (const [a, b] of cuts) for (let k = 0; k < 3; k++) c[k] += (a[k] + b[k]) / (2 * cuts.length);
    const vert = (p, s) => [p[0], p[1], p[2], n.x * s, n.y * s, n.z * s];
    for (const [a, b] of cuts) {
      sides[0].push({ v: [vert(b, -1), vert(a, -1), vert(c, -1)], mat: INSIDE });
      sides[1].push({ v: [vert(a, 1), vert(b, 1), vert(c, 1)], mat: INSIDE });
    }
  }
  return sides;
}

function bounds(tris) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) for (const v of t.v) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); }
  const size = max.map((x, i) => x - min[i]);
  return { center: min.map((x, i) => x + size[i] / 2), size, extent: Math.hypot(...size) };
}

function toGeometry(tris, center) {
  const sorted = [...tris].sort((a, b) => a.mat - b.mat);
  const pos = new Float32Array(sorted.length * 9);
  const nor = new Float32Array(sorted.length * 9);
  const g = new BufferGeometry();
  sorted.forEach((t, i) => {
    t.v.forEach((v, j) => {
      for (let k = 0; k < 3; k++) {
        pos[i * 9 + j * 3 + k] = v[k] - center[k];
        nor[i * 9 + j * 3 + k] = v[k + 3];
      }
    });
    const last = g.groups.at(-1);
    if (last?.materialIndex === t.mat) last.count += 3;
    else g.addGroup(i * 3, 3, t.mat);
  });
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  return g;
}

/**
 * Découpe une pièce. cuts : plans imposés par le coup d'épée ({ normal, point }), en repère de la pièce.
 * Renvoie des morceaux { geometry, center, extent, upper } ; upper vaut vrai au-dessus de la première entaille.
 */
export function shatter(geometry, cuts, count = 16, random = Math.random) {
  let parts = [{ tris: toTriangles(geometry), upper: false }];
  cuts.forEach(({ normal, point }, i) => {
    parts = parts.flatMap(({ tris, upper }) => {
      const [a, b] = slice(tris, normal, normal.dot(point));
      return [{ tris: a, upper: i === 0 || upper }, { tris: b, upper: i > 0 && upper }];
    }).filter((p) => p.tris.length);
  });
  for (const p of parts) p.box = bounds(p.tris);

  for (let guard = 0; parts.length < count && guard < count * 3; guard++) {
    parts.sort((a, b) => b.box.extent - a.box.extent);
    const [big, ...rest] = parts;
    // Coupe de préférence en travers du côté le plus long, avec de l'irrégularité.
    const [sx, sy, sz] = big.box.size;
    const normal = new Vector3((random() - 0.5) * sx * 1.6, (random() - 0.5) * sy * 1.6, (random() - 0.5) * sz * 1.6);
    const axis = big.box.size.indexOf(Math.max(sx, sy, sz));
    normal.setComponent(axis, normal.getComponent(axis) + Math.max(sx, sy, sz) * 0.7).normalize();
    const c = big.box.center.map((x, k) => x + (random() - 0.5) * big.box.size[k] * 0.25);
    const halves = slice(big.tris, normal, normal.dot(new Vector3(...c))).filter((h) => h.length);
    if (halves.length < 2) continue;
    parts = [...rest, ...halves.map((tris) => ({ tris, upper: big.upper, box: bounds(tris) }))];
  }
  return parts.map(({ tris, upper, box }) => ({
    geometry: toGeometry(tris, box.center), center: new Vector3(...box.center), extent: box.extent, upper,
  }));
}
