// La scène 3D : échiquier, pièces, caméra, sélection au doigt et déplacements.
import {
  ACESFilmicToneMapping, CanvasTexture, CircleGeometry, Color, DirectionalLight, Group, HemisphereLight, BoxGeometry,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, OrbitControls, PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry,
  PMREMGenerator, PointLight, Ray, Raycaster, RingGeometry, RoomEnvironment, Scene, Spherical, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from '../vendor/three.js';
import { Clock, ease } from './clock.js';
import { Effects } from './fx.js';
import { fight } from './fight.js';
import { HEIGHT, pieceGeometry } from './pieces.js';

const BACKGROUND = 0x14201d;
// Les cavaliers sont tournés de trois quarts : vus de dos, ils seraient méconnaissables.
const baseYaw = (type, color) => (color === 'w' ? Math.PI : 0) - (type === 'n' ? 0.95 : 0);

export const squarePosition = (sq) => new Vector3(sq.charCodeAt(0) - 97 - 3.5, 0, 4.5 - Number(sq[1]));
const squareAt = (x, z) => {
  const f = Math.floor(x + 4);
  const r = Math.floor(4 - z);
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? 'abcdefgh'[f] + (r + 1) : null;
};
const isDark = (f, r) => (f + r) % 2 === 0;

/** Générateur pseudo-aléatoire : la pierre du plateau est identique à chaque visite. */
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function boardTexture(anisotropy) {
  const S = 1656; // 9,2 unités à 180 px par case
  const U = S / 9.2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const c = canvas.getContext('2d');
  const rnd = seeded(7);

  // Cadre en noyer.
  c.fillStyle = '#3b2418';
  c.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    c.strokeStyle = `rgba(${rnd() > 0.5 ? '15,6,2' : '130,84,50'},${0.05 + rnd() * 0.09})`;
    c.lineWidth = 0.6 + rnd() * 2;
    const horizontal = i % 2;
    const edge = (rnd() * 0.6) * U;
    const offset = rnd() > 0.5 ? edge : S - edge;
    const from = rnd() * S;
    const len = 100 + rnd() * 500;
    c.beginPath();
    if (horizontal) { c.moveTo(from, offset); c.lineTo(from + len, offset + rnd() * 6 - 3); } else { c.moveTo(offset, from); c.lineTo(offset + rnd() * 6 - 3, from + len); }
    c.stroke();
  }
  const o = 0.6 * U;
  c.strokeStyle = '#c4934a';
  c.lineWidth = 5;
  c.strokeRect(o - 7, o - 7, 8 * U + 14, 8 * U + 14);

  // Cases en pierre veinée.
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const x = o + f * U;
      const y = o + (7 - r) * U;
      const dark = isDark(f, r);
      const tone = rnd() * 8 - 4;
      c.save();
      c.beginPath();
      c.rect(x, y, U, U);
      c.clip();
      c.fillStyle = dark ? `hsl(158 26% ${24 + tone * 0.5}%)` : `hsl(41 38% ${70 + tone * 0.6}%)`;
      c.fillRect(x, y, U, U);
      for (let i = 0; i < 9; i++) {
        c.strokeStyle = dark ? `rgba(190,225,205,${0.03 + rnd() * 0.12})` : `rgba(135,105,65,${0.03 + rnd() * 0.12})`;
        c.lineWidth = 0.5 + rnd() * 3.5;
        let px = x + rnd() * U;
        let py = y + rnd() * U;
        const a = rnd() * 6.28;
        c.beginPath();
        c.moveTo(px, py);
        for (let k = 0; k < 6; k++) {
          px += Math.cos(a) * 34 + (rnd() - 0.5) * 36;
          py += Math.sin(a) * 34 + (rnd() - 0.5) * 36;
          c.lineTo(px, py);
        }
        c.stroke();
      }
      c.strokeStyle = 'rgba(0,0,0,.28)';
      c.lineWidth = 1.5;
      c.strokeRect(x, y, U, U);
      c.restore();
    }
  }

  // Repères a–h et 1–8, lisibles depuis chaque camp.
  c.fillStyle = '#e3bd7c';
  c.font = `700 ${U * 0.3}px "Alegreya Sans", sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const label = (text, x, y, flip) => {
    c.save();
    c.translate(x, y);
    if (flip) c.rotate(Math.PI);
    c.fillText(text, 0, 2);
    c.restore();
  };
  for (let i = 0; i < 8; i++) {
    const p = o + (i + 0.5) * U;
    label('abcdefgh'[i], p, S - o / 2, false);
    label('abcdefgh'[i], p, o / 2, true);
    label(String(8 - i), o / 2, p, false);
    label(String(8 - i), S - o / 2, p, true);
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/** Nom de chaque case, affiché pendant l'écoute pour aider à dicter. */
function namesTexture(flip) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d');
  c.font = '700 50px "Alegreya Sans", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      c.save();
      c.translate(f * 128 + 64, (7 - r) * 128 + 64);
      if (flip) c.rotate(Math.PI);
      c.fillStyle = isDark(f, r) ? '#fff4d6' : '#1d2f29';
      c.fillText('abcdefgh'[f] + (r + 1), 0, 38);
      c.restore();
    }
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Stage {
  constructor(canvas, sound) {
    this.sound = sound;
    this.clock = new Clock();
    this.pieces = new Map(); // case → { mesh, type, color, materials }
    this.orientation = 'w';
    this.cinematic = true;
    this.onTap = null;
    this.margins = { top: 0, bottom: 0 };
    this.dirty = true;
    this.shakeAmount = 0;
    this.inCombat = false;

    const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.localClippingEnabled = true; // l'huile de la tour gagne peu à peu sa cible
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    this.renderer = renderer;

    const scene = new Scene();
    scene.background = new Color(BACKGROUND);
    const pmrem = new PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.3;
    this.scene = scene;

    scene.add(new HemisphereLight(0xdfeee6, 0x2a1c14, 0.32));
    const sun = new DirectionalLight(0xffdcae, 2.9);
    sun.position.set(-5.5, 9, 3.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -6.2, right: 6.2, top: 6.2, bottom: -6.2, near: 1, far: 22 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    const rim = new DirectionalLight(0x9fd0ff, 0.9);
    rim.position.set(6, 5, -7);
    scene.add(rim);
    this.spark = new PointLight(0xffb060, 0, 5, 1.6);
    scene.add(this.spark);

    this.camera = new PerspectiveCamera(32, 1, 0.1, 80);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, {
      enablePan: false, enableDamping: true, dampingFactor: 0.1, minPolarAngle: 0.05, maxPolarAngle: 1.35, rotateSpeed: 0.7,
    });
    this.controls.addEventListener('change', () => { this.dirty = true; });

    // Toutes les pièces affichées, même celles qui sont entre deux cases et donc absentes de this.pieces.
    this.pieceLayer = new Group();
    scene.add(this.pieceLayer);
    this.fx = new Effects(scene);
    this.#buildBoard();
    this.#buildMaterials();
    this.#listen(canvas);
    this.resize();
    window.addEventListener('resize', () => this.resize());

    let last = performance.now();
    const loop = (now) => {
      requestAnimationFrame(loop);
      if (this.manual) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.frame(dt);
    };
    requestAnimationFrame(loop);
  }

  /** Avance et dessine une image ; rien n'est redessiné quand la scène est immobile (batterie). */
  frame(dt) {
    const moving = this.clock.busy || this.fx.active || this.shakeAmount > 0;
    // Pas plus fins pendant un coup d'épée, pour une traînée de lame bien courbe.
    const steps = this.fx.weapon ? 4 : 1;
    let scaled = 0;
    for (let i = 0; i < steps; i++) {
      const part = this.clock.update(dt / steps);
      this.fx.update(part);
      scaled += part;
    }
    if (this.spark.intensity > 0) { this.spark.intensity = Math.max(0, this.spark.intensity - dt * 90); this.dirty = true; }
    if (this.emberLevel > 0) {
      this.emberLevel = Math.max(0, this.emberLevel - scaled * 0.75);
      for (const m of Object.values(this.inside)) m.emissiveIntensity = this.emberLevel * 0.4;
    }
    if (this.controls.enabled) this.controls.update();
    if (!moving && !this.dirty && !this.controls.autoRotate) return;
    if (moving || this.dirty) this.renderer.shadowMap.needsUpdate = true;
    this.dirty = false;

    const base = this.camera.position.clone();
    if (this.shakeAmount > 0) {
      const s = this.shakeAmount;
      this.camera.position.add(new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(s));
      this.shakeAmount = Math.max(0, s - dt * 0.35);
    }
    this.renderer.render(this.scene, this.camera);
    this.camera.position.copy(base);
  }

  // ---------- Construction ----------

  #buildBoard() {
    const top = new MeshStandardMaterial({ map: boardTexture(this.renderer.capabilities.getMaxAnisotropy()), roughness: 0.38, metalness: 0.05 });
    const plate = new Mesh(new PlaneGeometry(9.2, 9.2).rotateX(-Math.PI / 2), top);
    plate.receiveShadow = true;
    const box = new Mesh(new BoxGeometry(9.2, 0.4, 9.2), new MeshStandardMaterial({ color: 0x3a2317, roughness: 0.55 }));
    box.position.y = -0.202;
    const plinth = new Mesh(new BoxGeometry(9.5, 0.1, 9.5), new MeshStandardMaterial({ color: 0x9a7038, metalness: 0.8, roughness: 0.4 }));
    plinth.position.y = -0.38;

    // Table qui se fond dans le décor.
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const c = canvas.getContext('2d');
    const g = c.createRadialGradient(128, 128, 30, 128, 128, 128);
    g.addColorStop(0, '#2f4d44');
    g.addColorStop(0.5, 'rgba(30,50,44,.75)');
    g.addColorStop(1, 'rgba(20,32,29,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
    const felt = new CanvasTexture(canvas);
    felt.colorSpace = SRGBColorSpace;
    const table = new Mesh(new CircleGeometry(15, 48).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: felt, transparent: true, roughness: 0.95, envMapIntensity: 0.2 }));
    table.position.y = -0.43;
    table.receiveShadow = true;
    this.scene.add(plate, box, plinth, table);

    this.marks = new Group();
    this.scene.add(this.marks);
    const flat = (color, opacity) => new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.markMaterials = {
      last: flat(0xe0a83a, 0.34), selected: flat(0xffc84d, 0.62), move: flat(0xffc84d, 0.9), capture: flat(0xe8472f, 0.95), check: flat(0xe8321f, 0.6),
    };
    this.markShapes = {
      square: new PlaneGeometry(0.98, 0.98).rotateX(-Math.PI / 2),
      dot: new CircleGeometry(0.15, 28).rotateX(-Math.PI / 2),
      ring: new RingGeometry(0.37, 0.47, 40).rotateX(-Math.PI / 2),
    };
    this.names = new Mesh(new PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    this.names.position.y = 0.012;
    this.names.visible = false;
    this.scene.add(this.names);
  }

  #buildMaterials() {
    const std = (o) => new MeshStandardMaterial(o);
    this.materials = {
      w: [std({ color: 0xead6b0, roughness: 0.34, metalness: 0.02 }), std({ color: 0xc9963f, roughness: 0.27, metalness: 0.95 })],
      b: [std({ color: 0x37161a, roughness: 0.26, metalness: 0.12, envMapIntensity: 1.7 }), std({ color: 0xc3ccd0, roughness: 0.24, metalness: 0.95 })],
    };
    this.inside = {
      w: std({ color: 0xd8b98a, roughness: 0.8, emissive: 0xff7a1f, emissiveIntensity: 0 }),
      b: std({ color: 0x6b2a26, roughness: 0.8, emissive: 0xff4a12, emissiveIntensity: 0 }),
    };
    this.emberLevel = 0;
  }

  insideMaterial(color) { return this.inside[color]; }
  embers() { this.emberLevel = 1; }
  flash(at) { this.spark.position.copy(at); this.spark.intensity = 26; }
  shake(amount) { if (this.cinematic) this.shakeAmount = amount; }

  // ---------- Pièces ----------

  addPiece(type, color, sq) {
    const materials = this.materials[color];
    const mesh = new Mesh(pieceGeometry(type), materials);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.copy(squarePosition(sq));
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = baseYaw(type, color);
    this.pieceLayer.add(mesh);
    const piece = { mesh, type, color, materials };
    this.pieces.set(sq, piece);
    this.dirty = true;
    return piece;
  }

  removePiece(piece) {
    this.pieceLayer.remove(piece.mesh);
    for (const [sq, p] of this.pieces) if (p === piece) this.pieces.delete(sq);
    this.dirty = true;
  }

  /** Remet la scène en accord avec la position (chess.board()), sans animation. */
  setPosition(board) {
    this.clock.clear();
    this.fx.clear();
    if (this.inCombat) this.#endCombat(true);
    this.pieceLayer.clear();
    this.pieces.clear();
    this.controls.enabled = true;
    for (const row of board) for (const cell of row) if (cell) this.addPiece(cell.type, cell.color, cell.square);
    this.dirty = true;
  }

  /** Joue un coup au format détaillé de chess.js. */
  async animateMove(move) {
    const piece = this.pieces.get(move.from);
    if (!piece) return;
    const enPassant = move.flags.includes('e');
    const victim = move.captured ? this.pieces.get(enPassant ? move.to[0] + move.from[1] : move.to) : null;
    if (victim) await fight(this, piece, victim);
    this.pieces.delete(move.from);
    const slides = [this.#glide(piece, move.to, move.piece === 'n' && !victim)];
    if (move.san.startsWith('O-O')) {
      const long = move.san.startsWith('O-O-O');
      const rank = move.from[1];
      const rook = this.pieces.get((long ? 'a' : 'h') + rank);
      this.pieces.delete((long ? 'a' : 'h') + rank);
      const to = (long ? 'd' : 'f') + rank;
      slides.push(this.clock.wait(0.18).then(() => this.#glide(rook, to, true)).then(() => this.pieces.set(to, rook)));
    }
    await Promise.all(slides);
    this.pieces.set(move.to, piece);
    this.sound.move();
    if (move.promotion) await this.#promote(piece, move);
    if (move.san.endsWith('#')) await this.#topple(move.color === 'w' ? 'b' : 'w');
  }

  async #glide({ mesh, type, color }, to, hop) {
    const from = mesh.position.clone();
    const end = squarePosition(to);
    const yaw = mesh.rotation.y;
    const base = baseYaw(type, color);
    const back = yaw + Math.atan2(Math.sin(base - yaw), Math.cos(base - yaw));
    const d = from.distanceTo(end);
    await this.clock.tween(0.3 + d * 0.045, (k) => {
      mesh.position.lerpVectors(from, end, k);
      mesh.position.y = Math.sin(k * Math.PI) * (hop ? 1.15 : 0.13) + from.y * (1 - k);
      mesh.rotation.x = Math.sin(k * Math.PI) * (hop ? -0.22 : 0);
      mesh.rotation.y = yaw + (back - yaw) * k;
    });
    mesh.rotation.y = base;
  }

  async #promote(piece, move) {
    const { mesh } = piece;
    this.sound.notify();
    this.flash(mesh.position.clone().setY(0.8));
    await this.clock.tween(0.3, (k) => { mesh.scale.set(1 - k * 0.98, 1 + k * 0.6, 1 - k * 0.98); }, ease.in);
    this.removePiece(piece);
    const crowned = this.addPiece(move.promotion, move.color, move.to);
    this.fx.spark(mesh.position.clone().setY(0.7), new Vector3(0, 1, 0), 0xffd27a, 50, 2.4);
    await this.clock.tween(0.45, (k) => { const s = Math.max(0.01, k); crowned.mesh.scale.set(s, s, s); }, ease.back);
    crowned.mesh.scale.setScalar(1);
  }

  /** Mat : le roi vacille et tombe. */
  async #topple(color) {
    const king = [...this.pieces.values()].find((p) => p.type === 'k' && p.color === color);
    if (!king) return;
    const { mesh } = king;
    const yaw = mesh.rotation.y;
    await this.clock.wait(0.2);
    await this.clock.tween(0.5, (k) => { mesh.rotation.z = Math.sin(k * Math.PI * 3) * 0.09 * k; }, ease.linear);
    await this.clock.tween(0.55, (k) => {
      mesh.rotation.z = (Math.PI / 2 - 0.07) * k;
      mesh.rotation.y = yaw + 0.35 * k;
      mesh.position.y = 0.3 * k;
    }, ease.in);
    this.shake(0.05);
    this.sound.move();
  }

  // ---------- Repères sur les cases ----------

  mark({ selected = null, targets = [], last = [], check = null } = {}) {
    this.marks.clear();
    const add = (sq, shape, material, y) => {
      const m = new Mesh(this.markShapes[shape], this.markMaterials[material]);
      m.position.copy(squarePosition(sq)).setY(y);
      this.marks.add(m);
    };
    for (const sq of last) add(sq, 'square', 'last', 0.004);
    if (check) add(check, 'square', 'check', 0.006);
    if (selected) add(selected, 'square', 'selected', 0.008);
    for (const { sq, capture } of targets) add(sq, capture ? 'ring' : 'dot', capture ? 'capture' : 'move', 0.01);
    this.dirty = true;
  }

  showNames(visible) {
    if (visible && this.names.userData.side !== this.orientation) {
      this.names.material.map?.dispose();
      this.names.material.map = namesTexture(this.orientation === 'b');
      this.names.material.needsUpdate = true;
      this.names.userData.side = this.orientation;
    }
    this.names.visible = visible;
    this.dirty = true;
  }

  // ---------- Caméra ----------

  resize() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const shift = (this.margins.bottom - this.margins.top) / 2;
    this.camera.setViewOffset(w, h, 0, shift, w, h);
    this.camera.updateProjectionMatrix();
    if (!this.inCombat) this.frameBoard();
    this.dirty = true;
  }

  setMargins(top, bottom) {
    if (this.margins.top === top && this.margins.bottom === bottom) return;
    this.margins = { top, bottom };
    this.resize();
  }

  /** Position de caméra qui cadre tout le plateau entre les bandeaux de l'interface. */
  #homePose() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    const free = Math.max(0.3, (h - this.margins.top - this.margins.bottom) / h);
    const portrait = w < h;
    const polar = portrait ? 0.6 : 0.82;
    const s = this.orientation === 'w' ? 1 : -1;
    const dir = new Vector3(0, Math.cos(polar), Math.sin(polar) * s);
    const target = new Vector3(0, 0, portrait ? 0 : 0.25 * s);
    const cam = new PerspectiveCamera(this.camera.fov, w / h);
    const corners = [];
    for (const x of [-4.55, 4.55]) for (const z of [-4.55, 4.55]) corners.push([x, -0.3, z], [x * 0.88, 1.1, z * 0.88]);
    let lo = 5;
    let hi = 60;
    for (let i = 0; i < 24; i++) {
      const d = (lo + hi) / 2;
      cam.position.copy(target).addScaledVector(dir, d);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      const fits = corners.every((c) => {
        const p = new Vector3(...c).project(cam);
        return Math.abs(p.x) < 0.985 && Math.abs(p.y) < free * 0.97;
      });
      if (fits) hi = d; else lo = d;
    }
    return { position: target.clone().addScaledVector(dir, hi), target, distance: hi };
  }

  frameBoard() {
    const { position, target, distance } = this.#homePose();
    this.camera.position.copy(position);
    this.controls.target.copy(target);
    this.controls.minDistance = Math.min(6, distance);
    this.controls.maxDistance = distance * 1.35;
    this.controls.update();
    this.dirty = true;
  }

  setOrientation(color) {
    this.orientation = color;
    this.showNames(this.names.visible);
    if (this.inCombat) this.saved = null; else this.frameBoard();
  }

  /** Fait pivoter la vue jusqu'au camp indiqué (partie sur un même écran). */
  async turnTo(color) {
    if (color === this.orientation) return;
    if (this.inCombat) await this.returning; // laisse le gros plan se terminer
    this.orientation = color;
    this.showNames(this.names.visible);
    const { position, target } = this.#homePose();
    const from = new Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    const to = new Spherical().setFromVector3(position.clone().sub(target));
    if (to.theta <= from.theta) to.theta += Math.PI * 2;
    const start = this.controls.target.clone();
    const now = new Spherical();
    this.controls.enabled = false;
    await this.clock.tween(1, (k) => {
      now.set(from.radius + (to.radius - from.radius) * k, from.phi + (to.phi - from.phi) * k, from.theta + (to.theta - from.theta) * k);
      this.controls.target.lerpVectors(start, target, k);
      this.camera.position.setFromSpherical(now).add(this.controls.target);
      this.camera.lookAt(this.controls.target);
    });
    this.controls.enabled = true;
    this.frameBoard();
  }

  setDemo(on) {
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = 0.55;
    this.controls.enabled = true;
    this.dirty = true;
  }

  /**
   * Plan rapproché sur le duel ; release() ramène la vue précédente.
   * actors : les deux pièces du duel ; end : dernière cible cadrée si la caméra doit suivre l'action.
   */
  combatCamera(target, dir, height, actors, end = target) {
    if (!this.cinematic || this.controls.autoRotate) return { position: this.camera.position.clone(), pan() {}, release() {} };
    const cam = this.camera;
    this.saved = { position: cam.position.clone(), target: this.controls.target.clone() };
    this.inCombat = true;
    this.controls.enabled = false;
    const focus = target.clone().addScaledVector(dir, -0.4).setY(height * 0.4);
    const lateral = new Vector3(-dir.z, 0, dir.x);
    if (lateral.dot(this.saved.position) < 0) lateral.negate();
    const toward = (l) => l.clone().addScaledVector(dir, -0.25).setY(0.78).normalize();
    // Pièces qui masqueraient l'action, vues depuis ce côté.
    const crowd = (l) => {
      const views = [focus, focus.clone().add(end).sub(target)].map((f) => new Ray(f, toward(l)));
      return [...this.pieces.values()].filter((p) => !actors.includes(p) && views.some((ray) => {
        const middle = p.mesh.position.clone().setY(HEIGHT[p.type] * 0.6);
        return ray.distanceSqToPoint(middle) < 0.62 ** 2 && middle.distanceToSquared(ray.origin) > 0.1;
      }));
    };
    const opposite = lateral.clone().negate();
    if (crowd(opposite).length < crowd(lateral).length) lateral.copy(opposite);
    // Celles qui gênent encore se font toutes petites le temps du combat.
    const ducking = crowd(lateral);
    const duck = (from, to, time) => this.clock.tween(time, (k) => { for (const p of ducking) p.mesh.scale.setScalar(from + (to - from) * k); });
    if (ducking.length) duck(1, 0.32, 0.4);
    const reach = 5.2 / Math.min(1, cam.aspect * 1.12);
    const to = focus.clone().addScaledVector(toward(lateral), reach);
    this.#fly(to, focus, 0.75);
    return {
      position: to,
      pan: (offset, duration) => this.#fly(cam.position.clone().add(offset), this.controls.target.clone().add(offset), duration),
      release: () => {
        if (ducking.length) duck(0.32, 1, 0.45);
        this.#endCombat(false);
      },
    };
  }

  #fly(position, target, duration) {
    const p = this.camera.position.clone();
    const t = this.controls.target.clone();
    return this.clock.tween(duration, (k) => {
      this.camera.position.lerpVectors(p, position, k);
      this.controls.target.lerpVectors(t, target, k);
      this.camera.lookAt(this.controls.target);
    });
  }

  #endCombat(now) {
    const to = this.saved || this.#homePose();
    this.saved = null;
    const done = () => { this.inCombat = false; this.controls.enabled = true; this.controls.update(); };
    if (now) {
      this.camera.position.copy(to.position);
      this.controls.target.copy(to.target);
      done();
    } else {
      this.returning = this.#fly(to.position, to.target, 0.65).then(done);
    }
  }

  // ---------- Toucher ----------

  #listen(canvas) {
    let down = null;
    canvas.addEventListener('pointerdown', (e) => {
      down = down ? { multi: true } : { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointercancel', () => { down = null; });
    canvas.addEventListener('pointerup', (e) => {
      const d = down;
      down = null;
      if (!d || d.multi || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return;
      const box = canvas.getBoundingClientRect();
      this.onTap?.(this.pick(e.clientX - box.left, e.clientY - box.top));
    });
  }

  /** Case de la pièce touchée et case du plateau sous le doigt : elles diffèrent quand une pièce haute dépasse. */
  pick(x, y) {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    const caster = new Raycaster();
    caster.setFromCamera(new Vector2((x / w) * 2 - 1, 1 - (y / h) * 2), this.camera);
    const hit = caster.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), 0), new Vector3());
    let piece = null;
    let nearest = Infinity;
    const onRay = new Vector3();
    for (const [sq, p] of this.pieces) {
      const base = p.mesh.position;
      const top = base.clone().setY(base.y + HEIGHT[p.type] * 0.92);
      if (caster.ray.distanceSqToSegment(base, top, onRay) > 0.27 ** 2) continue;
      const d = onRay.distanceTo(caster.ray.origin);
      if (d < nearest) { nearest = d; piece = sq; }
    }
    return { piece, square: hit && squareAt(hit.x, hit.z) };
  }
}
