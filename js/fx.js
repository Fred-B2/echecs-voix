// Éclats, étincelles et traînée de lame.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, Group, Mesh, MeshBasicMaterial,
  Points, PointsMaterial, Quaternion, Sprite, SpriteMaterial, Vector3,
} from '../vendor/three.js';

const BOARD = 4.6;
const TABLE = -0.42;
const MAX = 140;
const TRAIL = 44;

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.shards = [];
    this.sparks = [];
    this.puffs = [];
    this.held = new Group(); // objets de combat posés dans la scène, effacés avec le reste
    scene.add(this.held);

    const dot = document.createElement('canvas');
    dot.width = dot.height = 32;
    const c = dot.getContext('2d');
    const grad = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, '#fff');
    grad.addColorStop(0.35, 'rgba(255,255,255,.7)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = grad;
    c.fillRect(0, 0, 32, 32);

    const soft = new CanvasTexture(dot);
    this.smokeTexture = soft;

    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(MAX * 3), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(MAX * 3), 3));
    this.points = new Points(g, new PointsMaterial({
      size: 0.085, map: soft, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending,
    }));
    this.points.frustumCulled = false;
    this.points.visible = false;

    const t = new BufferGeometry();
    t.setAttribute('position', new BufferAttribute(new Float32Array(TRAIL * 6), 3));
    t.setAttribute('color', new BufferAttribute(new Float32Array(TRAIL * 6), 3));
    const index = [];
    for (let i = 0; i < TRAIL - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    t.setIndex(index);
    this.trail = new Mesh(t, new MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    }));
    this.trail.frustumCulled = false;
    this.trail.visible = false;
    this.samples = [];
    this.weapon = null;
    scene.add(this.points, this.trail);
  }

  get active() { return this.shards.length > 0 || this.sparks.length > 0 || this.puffs.length > 0 || this.samples.length > 0; }

  /** Suit la lame tant que weapon est défini ; la traînée s'efface ensuite d'elle-même. */
  follow(weapon, tint = [0.42, 0.5, 0.58]) {
    this.weapon = weapon;
    if (weapon) this.tint = tint;
  }

  spark(origin, dir, color, count = 34, force = 3.2) {
    for (let i = 0; i < count && this.sparks.length < MAX; i++) {
      const v = new Vector3(Math.random() - 0.5, Math.random() * 0.9 - 0.1, Math.random() - 0.5).normalize()
        .multiplyScalar(force * (0.3 + Math.random())).addScaledVector(dir, force * 0.4);
      const life = 0.25 + Math.random() * 0.5;
      this.sparks.push({ p: origin.clone(), v, life, max: life, color: new Color(color) });
    }
  }

  smoke(origin, dir, count = 14, force = 1.6) {
    for (let i = 0; i < count; i++) {
      const sprite = new Sprite(new SpriteMaterial({ map: this.smokeTexture, color: 0xcfd2cc, transparent: true, opacity: 0, depthWrite: false }));
      sprite.position.copy(origin);
      sprite.material.rotation = Math.random() * 6;
      const v = dir.clone().multiplyScalar(force * Math.random())
        .add(new Vector3(Math.random() - 0.5, Math.random() * 0.7, Math.random() - 0.5).multiplyScalar(0.7));
      const life = 0.6 + Math.random() * 0.8;
      this.scene.add(sprite);
      this.puffs.push({ sprite, v, life, max: life, size: 0.35 + Math.random() * 0.4 });
    }
  }

  addShard(mesh, extent) {
    this.scene.add(mesh);
    const shard = {
      mesh, radius: Math.min(0.12, extent * 0.22), v: new Vector3(), w: new Vector3(), free: false,
      life: 1.7 + Math.random() * 0.9,
    };
    this.shards.push(shard);
    return shard;
  }

  clear() {
    for (const s of this.shards) { this.scene.remove(s.mesh); s.mesh.geometry?.dispose(); }
    for (const p of this.puffs) this.#removePuff(p);
    this.shards = [];
    this.sparks = [];
    this.puffs = [];
    this.samples = [];
    this.weapon = null;
    this.held.clear();
    this.points.visible = this.trail.visible = false;
  }

  update(dt) {
    this.#updateShards(dt);
    this.#updateSparks(dt);
    this.#updateSmoke(dt);
    this.#updateTrail(dt);
  }

  #updateShards(dt) {
    const spin = new Quaternion();
    const axis = new Vector3();
    this.shards = this.shards.filter((s) => {
      if (!s.free) return true;
      const { mesh, v, w } = s;
      const p = mesh.position;
      v.y -= 11 * dt;
      p.addScaledVector(v, dt);
      const speed = w.length();
      if (speed > 0.01) mesh.quaternion.premultiply(spin.setFromAxisAngle(axis.copy(w).divideScalar(speed), speed * dt));
      const onBoard = Math.abs(p.x) < BOARD && Math.abs(p.z) < BOARD;
      const floor = (onBoard && p.y > TABLE / 2 ? 0 : TABLE) + s.radius;
      if (p.y < floor) {
        p.y = floor;
        if (v.y < 0) v.y *= -0.34;
        if (Math.abs(v.y) < 0.35) v.y = 0;
        v.x *= 0.72; v.z *= 0.72;
        w.multiplyScalar(0.6);
      }
      s.life -= dt;
      if (s.life < 0.45) mesh.scale.setScalar(Math.max(0.001, s.life / 0.45));
      if (s.life > 0) return true;
      this.scene.remove(mesh);
      mesh.geometry?.dispose();
      return false;
    });
  }

  #updateSparks(dt) {
    this.sparks = this.sparks.filter((s) => (s.life -= dt) > 0);
    const pos = this.points.geometry.attributes.position;
    const col = this.points.geometry.attributes.color;
    this.sparks.forEach((s, i) => {
      s.v.y -= 7 * dt;
      s.v.multiplyScalar(1 - 1.6 * dt);
      s.p.addScaledVector(s.v, dt);
      if (s.p.y < 0.02) { s.p.y = 0.02; s.v.y *= -0.4; }
      const k = (s.life / s.max) * 2;
      pos.setXYZ(i, s.p.x, s.p.y, s.p.z);
      col.setXYZ(i, s.color.r * k, s.color.g * k, s.color.b * k);
    });
    this.points.geometry.setDrawRange(0, this.sparks.length);
    this.points.visible = this.sparks.length > 0;
    pos.needsUpdate = col.needsUpdate = true;
  }

  #removePuff({ sprite }) {
    this.scene.remove(sprite);
    sprite.material.dispose();
  }

  #updateSmoke(dt) {
    this.puffs = this.puffs.filter((p) => {
      p.life -= dt;
      if (p.life <= 0) { this.#removePuff(p); return false; }
      const age = 1 - p.life / p.max;
      p.v.multiplyScalar(1 - Math.min(1, 2.6 * dt));
      p.v.y += 0.35 * dt;
      p.sprite.position.addScaledVector(p.v, dt);
      p.sprite.scale.setScalar(p.size * (0.35 + 1.3 * Math.sqrt(age)));
      p.sprite.material.opacity = 0.5 * Math.min(1, age * 12) * (1 - age);
      return true;
    });
  }

  #updateTrail(dt) {
    for (const s of this.samples) s.age += dt;
    if (this.weapon) {
      const { base, tip } = this.weapon.userData;
      this.weapon.updateWorldMatrix(true, false);
      this.samples.unshift({
        a: new Vector3(0, base + (tip - base) * 0.35, 0).applyMatrix4(this.weapon.matrixWorld),
        b: new Vector3(0, tip, 0).applyMatrix4(this.weapon.matrixWorld), age: 0,
      });
    }
    this.samples = this.samples.filter((s) => s.age < 0.16).slice(0, TRAIL);
    const pos = this.trail.geometry.attributes.position;
    const col = this.trail.geometry.attributes.color;
    this.samples.forEach((s, i) => {
      const k = (1 - s.age / 0.16) ** 2;
      pos.setXYZ(i * 2, s.a.x, s.a.y, s.a.z);
      pos.setXYZ(i * 2 + 1, s.b.x, s.b.y, s.b.z);
      const [r, g, b] = this.tint;
      col.setXYZ(i * 2, 0.13 * r * k, 0.13 * g * k, 0.13 * b * k);
      col.setXYZ(i * 2 + 1, r * k, g * k, b * k);
    });
    this.trail.geometry.setDrawRange(0, Math.max(0, this.samples.length - 1) * 6);
    this.trail.visible = this.samples.length > 1;
    pos.needsUpdate = col.needsUpdate = true;
  }
}
