// Pièces classiques (style Staunton) modelées par le code, plus les armes des combats.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry,
  Euler, ExtrudeGeometry, Group, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, Path, Quaternion, Shape, ShapeGeometry,
  SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, toCreasedNormals,
} from '../vendor/three.js';

export const HEIGHT = { p: 0.8, r: 0.96, n: 1.14, b: 1.2, q: 1.42, k: 1.62 };
const RADIUS = { p: 0.27, r: 0.32, n: 0.33, b: 0.31, q: 0.35, k: 0.36 };
const BODY = 0;
const TRIM = 1;

const place = (geometry, { at = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1] } = {}) =>
  geometry.applyMatrix4(new Matrix4().compose(
    new Vector3(...at), new Quaternion().setFromEuler(new Euler(...rot)), new Vector3(...scale)));

const ball = (r, at, scale) => place(new SphereGeometry(r, 24, 16), { at, scale });
const ring = (r, y, tube, squash = 1) => place(new TorusGeometry(r, tube, 10, 40), { at: [0, y, 0], rot: [Math.PI / 2, 0, 0], scale: [1, 1, squash] });

/** Solide de révolution fermé : le tracé part de l'axe et y revient. */
function lathe(draw, divisions = 8) {
  const path = new Path();
  path.moveTo(0, 0);
  draw(path);
  return new LatheGeometry(path.getPoints(divisions), 40);
}

/** Pied et fût communs, jusqu'à la collerette. */
function foot(path, R, neck, collar) {
  path.lineTo(R, 0);
  path.quadraticCurveTo(R + 0.02, 0.05, R - 0.015, 0.09);
  path.lineTo(R * 0.86, 0.115);
  path.quadraticCurveTo(R * 0.92, 0.19, R * 0.66, 0.235);
  path.bezierCurveTo(neck * 1.25, 0.3, neck, collar * 0.62, neck, collar);
}

/** Volume lissé le long d'une courbe du plan (z, y) : encolure, tête, crinière du cavalier. */
function loft(sections, steps = 28, sides = 20) {
  const curve = new CatmullRomCurve3(sections.map(([z, y]) => new Vector3(0, y, z)));
  const at = (t, k) => {
    const x = t * (sections.length - 1);
    const i = Math.min(Math.floor(x), sections.length - 2);
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    return sections[i][k] * (1 - s) + sections[i + 1][k] * s;
  };
  const rings = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const n = new Vector3(0, -tan.z, tan.y);
    const round = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(t * 2 - 1), 14)));
    const deep = at(t, 2) * round;
    const wide = at(t, 3) * round;
    rings.push(Array.from({ length: sides }, (_, j) => {
      const a = (j / sides) * Math.PI * 2;
      return p.clone().addScaledVector(n, Math.cos(a) * deep).add(new Vector3(Math.sin(a) * wide, 0, 0));
    }));
  }
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      tri(rings[i][j], rings[i][k], rings[i + 1][j]);
      tri(rings[i][k], rings[i + 1][k], rings[i + 1][j]);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  return g;
}

/** Assure des faces tournées vers l'extérieur (volume signé positif). */
function outward(g) {
  const p = g.attributes.position.array;
  let volume = 0;
  for (let i = 0; i < p.length; i += 9) {
    volume += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7])
      - p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6])
      + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6]);
  }
  if (volume < 0) {
    for (let i = 0; i < p.length; i += 9) {
      for (let k = 0; k < 3; k++) [p[i + 3 + k], p[i + 6 + k]] = [p[i + 6 + k], p[i + 3 + k]];
    }
  }
  return g;
}

function assemble(parts) {
  const chunks = parts.map(([geometry, material]) => {
    let g = geometry.index ? geometry.toNonIndexed() : geometry;
    g = outward(g);
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
    g.clearGroups();
    return { g: toCreasedNormals(g, 0.7), material };
  }).sort((a, b) => a.material - b.material);

  const total = chunks.reduce((n, c) => n + c.g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const out = new BufferGeometry();
  let offset = 0;
  for (const { g, material } of chunks) {
    const count = g.attributes.position.count;
    pos.set(g.attributes.position.array, offset * 3);
    nor.set(g.attributes.normal.array, offset * 3);
    const last = out.groups.at(-1);
    if (last?.materialIndex === material) last.count += count;
    else out.addGroup(offset, count, material);
    offset += count;
  }
  out.setAttribute('position', new BufferAttribute(pos, 3));
  out.setAttribute('normal', new BufferAttribute(nor, 3));
  out.computeBoundingSphere();
  return out;
}

/** Couronne du roi, centrée sur son bandeau. */
const CROWN_Y = 1.265;
function crownParts() {
  const band = [[0.198, -0.035], [0.236, -0.035], [0.242, 0], [0.236, 0.035], [0.198, 0.035], [0.198, -0.035]];
  const parts = [new LatheGeometry(band.map(([r, y]) => new Vector2(r, y)), 40)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const at = (r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
    parts.push(place(new ConeGeometry(0.036, 0.115, 10), { at: at(0.219, 0.085) }), ball(0.021, at(0.219, 0.145)));
  }
  for (const turn of [0, Math.PI / 2]) parts.push(place(new TorusGeometry(0.205, 0.015, 8, 28, Math.PI), { rot: [0, turn, 0] }));
  parts.push(ball(0.034, [0, 0.215, 0]), place(new BoxGeometry(0.046, 0.17, 0.042), { at: [0, 0.3, 0] }), place(new BoxGeometry(0.135, 0.046, 0.042), { at: [0, 0.32, 0] }));
  return parts.map((g) => [place(g, { at: [0, CROWN_Y, 0] }), TRIM]);
}

const builders = {
  p(R) {
    const neck = 0.095;
    return [
      [lathe((p) => { foot(p, R, neck, 0.47); p.lineTo(neck, 0.52); p.lineTo(0, 0.52); }), BODY],
      [ball(0.158, [0, 0.635, 0]), BODY],
      [ring(0.11, 0.475, 0.042, 0.55), TRIM],
    ];
  },
  r(R) {
    const neck = 0.17;
    const parts = [
      [lathe((p) => {
        foot(p, R, neck, 0.6);
        p.quadraticCurveTo(neck + 0.01, 0.67, 0.25, 0.7);
        p.lineTo(0.25, 0.85); p.lineTo(0.17, 0.85); p.lineTo(0.16, 0.8); p.lineTo(0, 0.8);
      }), BODY],
      [ring(neck + 0.015, 0.6, 0.035, 0.6), TRIM],
    ];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const w = 0.32;
      const s = new Shape();
      s.absarc(0, 0, 0.25, a - w, a + w, false);
      s.absarc(0, 0, 0.17, a + w, a - w, true);
      s.closePath();
      const g = new ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false, curveSegments: 6 });
      parts.push([place(g, { at: [0, 0.96, 0], rot: [Math.PI / 2, 0, 0] }), BODY]);
    }
    return parts;
  },
  b(R) {
    const neck = 0.1;
    return [
      [lathe((p) => {
        foot(p, R, neck, 0.66);
        p.lineTo(0.12, 0.71);
        p.bezierCurveTo(0.24, 0.78, 0.2, 0.95, 0.05, 1.1);
        p.lineTo(0, 1.12);
      }), BODY],
      [ball(0.045, [0, 1.145, 0]), TRIM],
      [ring(0.125, 0.665, 0.045, 0.5), TRIM],
      [ring(0.1, 0.74, 0.025, 0.7), TRIM],
      [place(new TorusGeometry(0.163, 0.014, 8, 36), { at: [0, 0.905, 0.02], rot: [1.02, 0, 0], scale: [1, 1.12, 1] }), TRIM],
    ];
  },
  q(R) {
    const neck = 0.115;
    const parts = [
      [lathe((p) => {
        foot(p, R, neck, 0.84);
        p.bezierCurveTo(neck + 0.01, 0.98, 0.17, 1.12, 0.24, 1.22);
        p.lineTo(0.19, 1.215);
        p.quadraticCurveTo(0.13, 1.3, 0, 1.33);
      }), BODY],
      [ball(0.055, [0, 1.36, 0]), TRIM],
      [ring(0.15, 0.845, 0.045, 0.5), TRIM],
      [ring(0.125, 0.92, 0.028, 0.7), TRIM],
    ];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      parts.push([ball(0.036, [Math.sin(a) * 0.225, 1.235, Math.cos(a) * 0.225]), TRIM]);
    }
    return parts;
  },
  k(R) {
    const neck = 0.125;
    return [
      [lathe((p) => {
        foot(p, R, neck, 0.9);
        p.bezierCurveTo(neck + 0.01, 1.02, 0.17, 1.14, 0.225, 1.24);
        p.quadraticCurveTo(0.225, 1.28, 0.19, 1.29);
        p.quadraticCurveTo(0.1, 1.38, 0, 1.4);
      }), BODY],
      [ring(0.16, 0.905, 0.048, 0.5), TRIM],
      [ring(0.135, 0.985, 0.028, 0.7), TRIM],
      ...crownParts(),
    ];
  },
  n(R) {
    // [z, y, profondeur, largeur] ; le cheval regarde vers +z.
    const neck = [[0.0, 0.2, 0.24, 0.21], [-0.05, 0.36, 0.23, 0.17], [-0.09, 0.55, 0.2, 0.14], [-0.06, 0.74, 0.165, 0.12], [0.0, 0.9, 0.13, 0.105], [0.04, 0.99, 0.08, 0.07]];
    const head = [[-0.07, 0.98, 0.09, 0.075], [0.03, 0.93, 0.135, 0.115], [0.13, 0.86, 0.12, 0.1], [0.23, 0.775, 0.085, 0.076], [0.31, 0.71, 0.078, 0.072], [0.355, 0.67, 0.05, 0.05]];
    const mane = [[-0.2, 0.32, 0.03, 0.025], [-0.29, 0.5, 0.055, 0.035], [-0.255, 0.72, 0.065, 0.036], [-0.16, 0.92, 0.065, 0.034], [-0.04, 1.06, 0.05, 0.03], [0.07, 1.06, 0.022, 0.02]];
    const parts = [
      [lathe((p) => {
        p.lineTo(R, 0);
        p.quadraticCurveTo(R + 0.02, 0.05, R - 0.015, 0.09);
        p.lineTo(R * 0.86, 0.115);
        p.quadraticCurveTo(R * 0.92, 0.19, R * 0.76, 0.24);
        p.lineTo(0, 0.28);
      }), BODY],
      [loft(neck), BODY],
      [loft(head), BODY],
      [loft(mane), TRIM],
      [ring(R * 0.77, 0.24, 0.025, 0.8), TRIM],
      // muserolle
      [place(new TorusGeometry(0.083, 0.012, 8, 28), { at: [0, 0.79, 0.21], rot: [0.68, 0, 0], scale: [0.98, 1.08, 1] }), TRIM],
    ];
    for (const side of [-1, 1]) {
      parts.push([place(new ConeGeometry(0.038, 0.15, 12), { at: [side * 0.062, 1.07, 0.0], rot: [-0.25, 0, side * -0.18] }), BODY]);
      parts.push([ball(0.021, [side * 0.103, 0.915, 0.1]), TRIM]);
      parts.push([ball(0.014, [side * 0.05, 0.725, 0.335]), TRIM]);
    }
    return parts;
  },
};

const cache = {};
export function pieceGeometry(type) {
  cache[type] ??= assemble([...builders[type](RADIUS[type]), [ring(RADIUS[type] * 0.87, 0.115, 0.022, 0.8), TRIM]]);
  return cache[type];
}

// ---------- Armes ----------

const steel = new MeshStandardMaterial({ color: 0xdfe6ea, metalness: 0.95, roughness: 0.18 });
const iron = new MeshStandardMaterial({ color: 0x6d7478, metalness: 0.85, roughness: 0.42 });
const gold = new MeshStandardMaterial({ color: 0xd9a441, metalness: 0.95, roughness: 0.28 });
const soot = new MeshStandardMaterial({ color: 0x080706, roughness: 1 });
const wood = new MeshStandardMaterial({ color: 0x6b3f22, roughness: 0.6 });
const feather = new MeshStandardMaterial({ color: 0xb8322a, roughness: 0.8 });
const cord = new MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.9 });
const leather = new MeshStandardMaterial({ color: 0x5a2f22, roughness: 0.8 });

function blade(length, width) {
  const s = new Shape();
  s.moveTo(-width, 0);
  s.lineTo(-width * 0.7, length * 0.84);
  s.lineTo(0, length);
  s.lineTo(width * 0.7, length * 0.84);
  s.closePath();
  const g = new ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.012, bevelSize: width * 0.55, bevelOffset: -width * 0.55, bevelSegments: 1, curveSegments: 10 });
  return new Mesh(g.translate(0, 0, -0.002), steel);
}

/** La lame suit +y, son tranchant ±x devient ±z après rotation : elle frappe vers l'avant. */
function sword({ length, width, guard }) {
  const g = new Group();
  const b = blade(length, width);
  b.position.y = 0.05;
  const cross = new Mesh(new CapsuleGeometry(0.017, guard, 4, 10).rotateZ(Math.PI / 2), gold);
  cross.position.y = 0.045;
  const grip = new Mesh(new CylinderGeometry(0.016, 0.019, 0.16, 10), leather);
  grip.position.y = -0.045;
  const pommel = new Mesh(new SphereGeometry(0.031, 14, 10), gold);
  pommel.position.y = -0.135;
  g.add(b, cross, grip, pommel);
  g.rotation.y = Math.PI / 2;
  g.userData = { base: 0.12, tip: length + 0.05 };
  return g;
}

/** Gantelet qui tient une arme. */
export function gauntlet() {
  const g = new Group();
  const palm = new Mesh(new BoxGeometry(0.075, 0.085, 0.09), iron);
  palm.position.set(0.015, -0.045, 0);
  g.add(palm);
  for (let i = 0; i < 4; i++) {
    const finger = new Mesh(new CapsuleGeometry(0.013, 0.05, 3, 8).rotateX(Math.PI / 2), iron);
    finger.position.set(-0.028, -0.012 - i * 0.024, 0.006);
    g.add(finger);
  }
  const cuff = new Mesh(new CylinderGeometry(0.05, 0.075, 0.12, 14).rotateX(-Math.PI / 2), iron);
  cuff.position.set(0.012, -0.045, -0.1);
  const rim = new Mesh(new TorusGeometry(0.073, 0.01, 8, 20), gold);
  rim.position.set(0.012, -0.045, -0.16);
  g.add(cuff, rim);
  return g;
}

const shadowed = (group) => { group.traverse((o) => { if (o.isMesh) o.castShadow = true; }); return group; };

/** L'épée courte du pion, tenue par un gantelet. */
export function makeSword() {
  const g = new Group();
  const tool = sword({ length: 0.5, width: 0.034, guard: 0.13 });
  g.add(tool, gauntlet());
  g.userData = tool.userData;
  return shadowed(g);
}

/** Sceptre royal, lourd comme une masse d'armes, tenu à deux mains le long de +y. */
export function makeMace() {
  const g = new Group();
  const add = (geometry, material, y) => { const m = new Mesh(geometry, material); m.position.y = y; g.add(m); return m; };
  add(new CylinderGeometry(0.024, 0.028, 0.86, 12), gold, 0.2);
  add(new CylinderGeometry(0.032, 0.032, 0.34, 12), leather, -0.02);
  add(new SphereGeometry(0.045, 16, 12), gold, -0.25);
  for (const y of [0.17, 0.46, 0.8]) add(new TorusGeometry(0.036, 0.013, 8, 20).rotateX(Math.PI / 2), gold, y);
  add(new SphereGeometry(0.105, 22, 16), iron, 0.64);
  for (let i = 0; i < 8; i++) { // ailettes
    const s = new Shape();
    s.moveTo(0.06, -0.15); s.lineTo(0.15, -0.06); s.lineTo(0.175, 0); s.lineTo(0.15, 0.06); s.lineTo(0.06, 0.15);
    s.closePath();
    add(new ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false }).translate(0, 0, -0.01), i % 2 ? steel : gold, 0.64).rotation.y = i * Math.PI / 4;
  }
  add(new SphereGeometry(0.04, 16, 12), feather, 0.85);
  for (const y of [0.1, -0.12]) { const hand = gauntlet(); hand.position.y = y + 0.04; hand.scale.setScalar(1.15); g.add(hand); }
  g.userData = { base: 0.4, tip: 0.85 };
  return shadowed(g);
}

/** Huile bouillante : brune, épaisse et très brillante. */
export const oil = new MeshStandardMaterial({ color: 0x5e4208, roughness: 0.07, metalness: 0.25, emissive: 0x4d3000, emissiveIntensity: 0.4 });

/** Flaque aux bords irréguliers, à plat sur le plateau. */
export function makePuddle() {
  const s = new Shape();
  for (let i = 0; i <= 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const r = 0.56 * (1 + 0.09 * Math.sin(3 * a + 0.6) + 0.06 * Math.sin(5 * a + 2) + 0.03 * Math.sin(9 * a));
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const m = new Mesh(new ShapeGeometry(s).rotateX(-Math.PI / 2), oil);
  m.receiveShadow = true;
  return m;
}

/** Chaudron tenu par deux gantelets. L'origine est son bec, à l'avant : le basculer revient à verser. */
export function makeCauldron() {
  const g = new Group();
  const R = 0.19;
  const profile = [[0, -0.23], [0.1, -0.22], [0.175, -0.15], [0.2, -0.06], [R, 0], [0.205, 0.015], [0.2, 0.03], [0.172, 0.025], [0.17, -0.05], [0.14, -0.14], [0, -0.18]];
  const add = (geometry, material, x, y, z) => {
    const m = new Mesh(geometry, material);
    m.position.set(x, y, z - R);
    g.add(m);
    return m;
  };
  add(new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), 32), iron, 0, 0, 0);
  add(new TorusGeometry(0.2, 0.014, 8, 32).rotateX(Math.PI / 2), gold, 0, 0.02, 0);
  const surface = add(new CylinderGeometry(0.17, 0.17, 0.008, 28), oil, 0, -0.012, 0);
  for (const x of [-1, 1]) {
    add(new TorusGeometry(0.05, 0.012, 8, 18), gold, x * 0.225, -0.05, 0);
    const hand = gauntlet();
    hand.position.set(x * 0.25, -0.03, -R);
    hand.scale.setScalar(1.2);
    g.add(hand);
  }
  g.userData = { surface };
  return shadowed(g);
}

/** Éclat d'acier effilé le long de +y, pour les lames de l'éventail et la pointe du carreau. */
function plate(length, foot, tip, material) {
  const s = new Shape();
  s.moveTo(-foot, 0);
  s.lineTo(-tip, length * 0.9);
  s.lineTo(0, length);
  s.lineTo(tip, length * 0.9);
  s.lineTo(foot, 0);
  s.closePath();
  return new Mesh(new ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: false }), material);
}

/**
 * Éventail d'acier de la dame, déployé dans le plan (x, y) autour de son rivet.
 * open(k) : 0 = replié, 1 = ouvert.
 */
export function makeFan() {
  const g = new Group();
  const N = 11;
  const blades = Array.from({ length: N }, (_, i) => {
    const blade = new Group();
    const steelPart = plate(0.46, 0.012, 0.052, steel);
    const lacquer = plate(0.34, 0.008, 0.036, feather);
    lacquer.scale.z = 2; // visible sur les deux faces
    lacquer.position.set(0, 0.03, -0.003);
    const line = new Mesh(new BoxGeometry(0.084, 0.012, 0.014), gold);
    line.position.set(0, 0.385, 0.003);
    blade.add(steelPart, lacquer, line);
    blade.position.z = (i - N / 2) * 0.0035;
    g.add(blade);
    return blade;
  });
  const rivet = new Mesh(new CylinderGeometry(0.026, 0.026, 0.06, 16).rotateX(Math.PI / 2), gold);
  g.add(rivet);
  g.userData.open = (k) => blades.forEach((b, i) => { b.rotation.z = (i / (N - 1) - 0.5) * 2.5 * k; });
  return shadowed(g);
}

/** Carreau d'arbalète, pointe vers +z, centré sur sa longueur. */
export function makeBolt() {
  const g = new Group();
  const shaft = new Mesh(new CylinderGeometry(0.011, 0.011, 0.34, 8).rotateX(Math.PI / 2), wood);
  const head = new Mesh(new ConeGeometry(0.027, 0.085, 8).rotateX(Math.PI / 2), steel);
  head.position.z = 0.2;
  g.add(shaft, head);
  for (const turn of [0, 2.1, 4.2]) {
    const vane = new Mesh(new BoxGeometry(0.004, 0.04, 0.09), feather);
    vane.position.set(-Math.sin(turn) * 0.024, Math.cos(turn) * 0.024, -0.125);
    vane.rotation.z = turn;
    g.add(vane);
  }
  return shadowed(g);
}

/** Arbalète pointée vers +z. draw(k) : 1 = corde tendue, 0 = détendue. */
export function makeCrossbow() {
  const g = new Group();
  const add = (geometry, material, x, y, z) => {
    const m = new Mesh(geometry, material);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  add(new BoxGeometry(0.05, 0.055, 0.56), wood, 0, 0, 0);
  add(new BoxGeometry(0.056, 0.12, 0.15), wood, 0, -0.03, -0.3);
  add(new BoxGeometry(0.058, 0.02, 0.4), gold, 0, 0.026, 0.05);
  add(new TorusGeometry(0.036, 0.008, 6, 18, Math.PI).rotateY(Math.PI / 2), iron, 0, 0.0, 0.29).rotation.x = Math.PI / 2; // étrier
  // L'arc : deux branches cintrées vers l'arrière.
  const arc = new CatmullRomCurve3([[-0.3, 0.13], [-0.2, 0.2], [0, 0.245], [0.2, 0.2], [0.3, 0.13]].map(([x, z]) => new Vector3(x, 0.02, z)));
  add(new TubeGeometry(arc, 28, 0.018, 8), steel, 0, 0, 0);
  for (const x of [-0.3, 0.3]) add(new SphereGeometry(0.024, 10, 8), gold, x, 0.02, 0.13);
  const cords = [-1, 1].map((x) => ({ x, mesh: add(new CylinderGeometry(0.005, 0.005, 1, 6).rotateX(Math.PI / 2), cord, 0, 0.042, 0) }));
  g.userData.draw = (k) => {
    const nut = new Vector3(0, 0.042, 0.12 - 0.22 * k);
    for (const { x, mesh } of cords) {
      const end = new Vector3(x * 0.3, 0.03, 0.13);
      const along = nut.clone().sub(end);
      mesh.position.copy(end).addScaledVector(along, 0.5);
      mesh.scale.z = along.length();
      mesh.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), along.normalize());
    }
  };
  // Une main sur la détente, l'autre sous le fût.
  const rear = gauntlet();
  rear.position.set(0, -0.06, -0.14);
  const front = gauntlet();
  front.position.set(0, -0.045, 0.1);
  front.rotation.z = 0.5;
  g.add(rear, front);
  g.userData.hands = { rear, front };
  return shadowed(g);
}

/**
 * Antérieur du cavalier, articulé à l'épaule et au genou, dans la matière de la pièce.
 * bend(épaule, genou) : 0 = jambe tendue vers le bas, négatif = vers l'avant.
 */
export function makeLeg([body, trim]) {
  const shoulder = new Group();
  const add = (parent, geometry, material, y, z = 0) => {
    const m = new Mesh(geometry, material);
    m.position.set(0, y, z);
    parent.add(m);
    return m;
  };
  add(shoulder, new SphereGeometry(0.075, 18, 12), body, 0);
  add(shoulder, new CylinderGeometry(0.07, 0.046, 0.26, 16), body, -0.13);
  const knee = new Group();
  knee.position.y = -0.26;
  shoulder.add(knee);
  add(knee, new SphereGeometry(0.05, 16, 12), body, 0);
  add(knee, new CylinderGeometry(0.043, 0.034, 0.22, 16), body, -0.11);
  add(knee, new SphereGeometry(0.041, 14, 10), body, -0.225);
  add(knee, new CylinderGeometry(0.044, 0.073, 0.095, 18), trim, -0.28, 0.008); // sabot
  const shoe = add(knee, new TorusGeometry(0.056, 0.014, 8, 22, Math.PI * 1.55), iron, -0.332, 0.008);
  shoe.rotation.set(Math.PI / 2, 0, Math.PI * 0.725);
  shoulder.userData.bend = (a, b) => { shoulder.rotation.x = a; knee.rotation.x = b; };
  return shadowed(shoulder);
}

/** Canon que la tour sort de sa muraille ; il pointe vers +z. */
export function makeCannon() {
  const g = new Group();
  const profile = [[0, -0.16], [0.075, -0.15], [0.115, -0.1], [0.118, 0], [0.1, 0.12], [0.088, 0.3], [0.112, 0.33], [0.112, 0.38], [0.074, 0.385], [0.07, 0.24], [0, 0.24]];
  const barrel = new Mesh(new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 28).rotateX(Math.PI / 2), iron);
  g.add(barrel);
  for (const [z, r] of [[-0.02, 0.12], [0.13, 0.101]]) {
    const band = new Mesh(new TorusGeometry(r, 0.012, 8, 28), gold);
    band.position.z = z;
    g.add(band);
  }
  g.userData = { muzzle: 0.4 };
  return shadowed(g);
}

/** Trappe blindée dans le torse de la tour. open(k) écarte les deux volets, de 0 (fermée) à 1 (ouverte). */
export function makeHatch() {
  const g = new Group();
  const R = 0.158;
  const sleeve = new Mesh(new CylinderGeometry(R, R, 0.16, 30, 1, true).rotateX(Math.PI / 2), iron);
  sleeve.position.z = 0.13;
  const rim = new Mesh(new TorusGeometry(R, 0.02, 10, 34), gold);
  rim.position.z = 0.21;
  const hollow = new Mesh(new CylinderGeometry(R, R, 0.01, 30).rotateX(Math.PI / 2), soot);
  hollow.position.z = 0.2;
  g.add(sleeve, rim, hollow);
  const hinges = [-1, 1].map((x) => {
    const hinge = new Group();
    hinge.position.set(x * R, 0, 0.215);
    const half = new Shape();
    half.absarc(0, 0, R * 0.97, Math.PI / 2, -Math.PI / 2, x > 0);
    half.closePath();
    const door = new Mesh(new ExtrudeGeometry(half, { depth: 0.016, bevelEnabled: false, curveSegments: 14 }), iron);
    door.position.x = -x * R;
    const stud = new Mesh(new SphereGeometry(0.017, 12, 8), gold);
    stud.position.set(-x * (R - 0.035), 0, 0.02);
    hinge.add(door, stud);
    g.add(hinge);
    return { hinge, x };
  });
  g.userData.open = (k) => { for (const { hinge, x } of hinges) hinge.rotation.y = x * k * 2.1; };
  return shadowed(g);
}

export const CANNONBALL = 0.075;
export function makeCannonball() {
  const m = new Mesh(new SphereGeometry(CANNONBALL, 22, 16), iron);
  m.castShadow = true;
  return m;
}
