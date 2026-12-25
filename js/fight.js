// Chorégraphie des prises. Pion : épée ; cavalier : sabot ; fou : arbalète, ou sa crosse de près ; tour : canon, ou huile bouillante de près ; dame : éventail, lancé ou en main ; roi : masse.
import { Group, Mesh, Object3D, Plane, QuadraticBezierCurve3, TubeGeometry, Vector3 } from '../vendor/three.js';
import { ease } from './clock.js';
import {
  CANNONBALL, HEIGHT, gauntlet, makeBolt, makeCannon, makeCannonball, makeCauldron, makeCrossbow, makeFan, makeHatch, makeLeg, makeMace, makePuddle,
  makeSword, oil, pieceGeometry,
} from './pieces.js';
import { shatter } from './shatter.js';

const UP = new Vector3(0, 1, 0);

// Poses [tangage, lacet] de l'épée du pion.
const SWORD = { rest: [0.35, -0.15], from: [-0.6, -0.9], hit: [1.35, -0.05], to: [2.0, 0.7] };

const turn = (from, to) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
const lerp = (a, b, k) => a + (b - a) * k;
const visible = (k) => Math.max(0.001, k); // une échelle nulle casserait les normales

/**
 * attacker / victim : objets { mesh, type, color, materials } de la scène.
 * Se termine quand l'attaquant est prêt à prendre la case ; les éclats finissent de retomber seuls.
 */
export async function fight(stage, attacker, victim) {
  const a = attacker.mesh;
  const v = victim.mesh;
  const start = a.position.clone();
  const target = v.position.clone();
  const dir = target.clone().sub(start).setY(0).normalize();
  const duel = {
    stage, attacker, victim, a, v, start, target, dir,
    side: new Vector3().crossVectors(UP, dir),
    yaw: a.rotation.y,
    facing: turn(a.rotation.y, Math.atan2(dir.x, dir.z)),
    victimHeight: HEIGHT[victim.type],
  };
  const near = start.distanceTo(target) < 1.5; // case voisine, diagonale comprise
  const attack = (near && CLOSE_ATTACKS[attacker.type]) || ATTACKS[attacker.type];
  await attack(duel);
}

// ---------- Gestes communs ----------

/** Les deux pièces se tournent l'une vers l'autre. */
function faceOff({ stage, a, v, dir, yaw, facing }) {
  stage.clock.tween(0.4, (k) => { a.rotation.y = lerp(yaw, facing, k); });
  const from = v.rotation.y;
  const to = turn(from, Math.atan2(-dir.x, -dir.z));
  stage.clock.tween(0.45, (k) => { v.rotation.y = lerp(from, to, k); });
}

/** La cible voit venir le coup et recule un peu. */
function flinch({ stage, v, target, dir }) {
  stage.clock.tween(0.3, (k) => { v.rotation.x = -0.14 * k; v.position.copy(target).addScaledVector(dir, 0.05 * k); }, ease.out);
}

/** Remplace la cible par ses morceaux, encore en place. cuts : plans { normal, point } orientés comme la scène, point en repère de la cible. */
function cutUp({ stage, victim, v }, cuts, count) {
  const back = v.quaternion.clone().invert();
  const planes = cuts.map(({ normal, point }) => ({ normal: normal.clone().applyQuaternion(back), point }));
  const materials = [...victim.materials, stage.insideMaterial(victim.color)];
  const shards = shatter(pieceGeometry(victim.type), planes, count).map((part) => {
    part.geometry.scale(v.scale.x, v.scale.y, v.scale.z); // la cible peut être déjà écrasée par le coup
    part.center.multiply(v.scale);
    const mesh = new Mesh(part.geometry, materials);
    mesh.castShadow = true;
    mesh.quaternion.copy(v.quaternion);
    mesh.position.copy(part.center).applyQuaternion(v.quaternion).add(v.position);
    return { shard: stage.fx.addShard(mesh, part.extent), upper: part.upper, home: mesh.position.clone() };
  });
  stage.removePiece(victim);
  stage.embers();
  return shards;
}

/**
 * Brise la cible : bref ralenti sur l'entaille, puis tout éclate.
 * push : force transmise vers l'arrière ; follow : fin du geste de l'attaquant, jouée pendant le ralenti ;
 * clean : coupe nette en deux, la moitié du haut glisse et tombe.
 */
async function breakVictim(duel, { cut, crush = false, push = 1, count = crush ? 24 : 18, clean = false, follow = () => {} }) {
  const { stage, victim, target, dir, side, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  const normal = side.clone().multiplyScalar(Math.sqrt(1 - cut ** 2) * 0.95).addScaledVector(UP, cut + 0.12).normalize();
  const shards = cutUp(duel, [{ normal, point: new Vector3(0, victimHeight * 0.55, 0) }], clean ? 2 : count);

  const slide = new Vector3().crossVectors(normal, dir).normalize();
  if (slide.y > 0) slide.negate();
  if (Math.abs(slide.y) < 0.2) slide.copy(dir);
  /** Un temps suspendu, puis le haut glisse le long de la coupe et les deux moitiés tombent. */
  async function cutInTwo() {
    await clock.wait(0.1);
    clock.slow = 1;
    const tops = shards.filter((s) => s.upper);
    const across = side.clone().addScaledVector(normal, -side.dot(normal)).normalize();
    if (across.y > 0) across.negate();
    await clock.tween(0.5, (k) => { for (const s of tops) s.shard.mesh.position.copy(s.home).addScaledVector(across, 0.24 * k); }, ease.in);
    for (const { shard, upper } of shards) {
      shard.v.copy(upper ? across : dir).multiplyScalar(upper ? 1.1 : 0.5).setY(upper ? -0.4 : 0.5);
      shard.w.copy(new Vector3().crossVectors(UP, upper ? across : dir)).multiplyScalar(upper ? 4.5 : 2.6);
      shard.radius = Math.max(shard.radius, 0.14);
      shard.life += 0.5;
      shard.free = true;
    }
    clock.wait(0.3).then(() => { sound.thud(); fx.smoke(target.clone().setY(0.1), UP, 6, 0.4); });
  }

  clock.slow = 0.12;
  await clock.tween(0.018);
  clock.slow = 0.55;
  follow();
  if (clean) { await cutInTwo(); return; }
  await clock.tween(crush ? 0.03 : 0.13, (k) => {
    for (const s of shards) if (s.upper) s.shard.mesh.position.copy(s.home).addScaledVector(slide, 0.16 * k).addScaledVector(normal, 0.05 * k);
  }, ease.out);
  clock.slow = 1;

  sound.shatter();
  const center = target.clone().setY(victimHeight * 0.4);
  for (const { shard } of shards) {
    const out = shard.mesh.position.clone().sub(center);
    shard.v.copy(out).multiplyScalar(crush ? 4.4 : 3)
      .addScaledVector(dir, (0.9 + Math.random() * 1.5) * push)
      .add(new Vector3((Math.random() - 0.5) * 1.6, 0.9 + Math.random() * 1.9, (Math.random() - 0.5) * 1.6));
    shard.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(15);
    shard.free = true;
  }
  fx.spark(center, dir, victim.color === 'w' ? 0xffe2b0 : 0xff7a4a, 26, 2);
}

// ---------- Pion : l'épée ----------

async function swordAttack(duel) {
  const { stage, attacker, victim, a, start, target, dir, side, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  const stand = target.clone().addScaledVector(dir, -0.95);
  const camera = stage.combatCamera(target, dir, victimHeight, [attacker, victim]);
  // L'arme apparaît dans la main la plus proche de la caméra (1 = main droite).
  const hand = side.dot(camera.position) > 0 ? -1 : 1;
  const rig = new Group();
  rig.rotation.order = 'YXZ';
  rig.position.set(-0.34 * hand, Math.max(0.42, HEIGHT[attacker.type] * 0.5), 0.14);
  const weapon = makeSword();
  rig.add(weapon);
  rig.scale.setScalar(0.001);
  a.add(rig);
  const blend = (from, to) => (k) => rig.rotation.set(lerp(from[0], to[0], k), lerp(from[1], to[1], k) * hand, 0);
  const { rest } = SWORD;
  blend(rest, rest)(0);

  sound.draw();
  clock.tween(0.4, (k) => rig.scale.setScalar(visible(k)), ease.back);
  faceOff(duel);
  await clock.wait(0.35);

  const distance = start.distanceTo(stand);
  await clock.tween(0.28 + distance * 0.075, (k) => {
    a.position.lerpVectors(start, stand, k);
    a.position.y = Math.abs(Math.sin(k * Math.PI * Math.max(1, Math.round(distance)))) * 0.05;
    a.rotation.x = Math.sin(k * Math.PI) * 0.12;
  });

  flinch(duel);
  await clock.tween(0.28, (k) => {
    blend(rest, SWORD.from)(k);
    a.rotation.x = -0.16 * k;
  }, ease.out);
  await clock.wait(0.07);

  sound.swing(false);
  fx.follow(weapon);
  await clock.tween(0.12, (k) => {
    blend(SWORD.from, SWORD.hit)(k);
    a.rotation.x = -0.16 + 0.36 * k;
  }, ease.in);

  const impact = target.clone().addScaledVector(dir, -0.16).setY(victimHeight * 0.58);
  sound.hit(false);
  fx.spark(impact, side, 0xffb65c, 38, 3.2);
  stage.flash(impact);
  stage.shake(0.06);
  await breakVictim(duel, {
    cut: 0.6,
    follow: () => clock.tween(0.16, blend(SWORD.hit, SWORD.to), ease.out).then(() => fx.follow(null)),
  });

  await clock.tween(0.42, (k) => { a.rotation.x = 0.2 * (1 - k); });
  await clock.wait(0.12);
  const last = [rig.rotation.x, rig.rotation.y * hand];
  await clock.tween(0.22, (k) => { blend(last, rest)(k); rig.scale.setScalar(visible(1 - k)); });
  a.remove(rig);
  a.rotation.x = 0;
  camera.release();
}

// ---------- Cavalier : il se cabre et frappe du sabot ----------

async function hoofAttack(duel) {
  const { stage, attacker, victim, a, start, target, dir, side, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  const stand = target.clone().addScaledVector(dir, -1);
  const camera = stage.combatCamera(target, dir, victimHeight, [attacker, victim]);
  const near = side.dot(camera.position) > 0 ? 1 : -1; // la jambe qui frappe est du côté de la caméra
  const legs = [near, -near].map((x) => {
    const leg = makeLeg(attacker.materials);
    leg.position.set(x * 0.15, 0.47, 0.1);
    leg.scale.setScalar(0.001);
    leg.userData.bend(-0.5, 0.9);
    a.add(leg);
    return leg;
  });
  const [kick, other] = legs;
  /** Cabré : le corps bascule en arrière sur le bord de son socle. */
  const rear = (angle) => { a.rotation.x = -angle; a.position.y = Math.sin(angle) * 0.3; };

  faceOff(duel);
  await clock.wait(0.3);

  // Bond jusqu'au contact.
  sound.swing(false);
  await clock.tween(0.42 + start.distanceTo(stand) * 0.05, (k) => {
    a.position.lerpVectors(start, stand, k);
    a.position.y = Math.sin(k * Math.PI) * 1.05;
    a.rotation.x = Math.sin(k * Math.PI) * -0.25;
  });
  sound.move();

  // Il se cabre et bat l'air de ses antérieurs.
  flinch(duel);
  clock.tween(0.25, (k) => { for (const leg of legs) leg.scale.setScalar(visible(k)); }, ease.out);
  await clock.tween(0.5, (k) => {
    rear(0.62 * k);
    kick.userData.bend(lerp(-0.5, -1.75, k), lerp(0.9, 1.45, k));
    other.userData.bend(lerp(-0.5, -1.3, k), lerp(0.9, 1.1, k));
  }, ease.out);
  await clock.tween(0.34, (k) => {
    const beat = Math.sin(k * Math.PI * 2) * 0.35;
    kick.userData.bend(-1.75 - beat, 1.45 + beat);
    other.userData.bend(-1.3 + beat, 1.1 - beat);
  }, ease.linear);

  // Ruade : la jambe se détend droit devant.
  sound.swing(true);
  await clock.tween(0.11, (k) => {
    rear(lerp(0.62, 0.12, k));
    a.position.x = stand.x + dir.x * 0.16 * k;
    a.position.z = stand.z + dir.z * 0.16 * k;
    kick.userData.bend(lerp(-1.75, -1.5, k), lerp(1.45, 0, k));
    other.userData.bend(lerp(-1.3, -0.7, k), lerp(1.1, 1.5, k));
  }, ease.in);

  const impact = target.clone().addScaledVector(dir, -0.2).setY(0.5);
  sound.thud();
  fx.spark(impact, dir, 0xffd9a0, 34, 3.2);
  fx.smoke(impact, dir, 6, 0.6);
  stage.flash(impact);
  stage.shake(0.1);
  await breakVictim(duel, { cut: 0.45, crush: true, push: 1.9 });

  // Il retombe sur son socle.
  await clock.wait(0.12);
  const at = a.position.clone();
  await clock.tween(0.32, (k) => {
    rear(0.12 * (1 - k));
    kick.userData.bend(lerp(-1.5, -0.3, k), lerp(0, 0.6, k));
    other.userData.bend(lerp(-0.7, -0.3, k), lerp(1.5, 0.6, k));
    for (const leg of legs) leg.scale.setScalar(visible(1 - Math.max(0, k * 2 - 1)));
    a.position.x = lerp(at.x, stand.x, k);
    a.position.z = lerp(at.z, stand.z, k);
  });
  a.remove(...legs);
  a.rotation.x = 0;
  a.position.y = 0;
  camera.release();
}

// ---------- Tour : elle tire au canon, de loin ----------

async function cannonAttack(duel) {
  const { stage, attacker, victim, a, start, target, dir, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  // La caméra cadre d'abord la tour, puis accompagne le boulet jusqu'à la cible.
  const firstView = start.clone().addScaledVector(dir, 0.9);
  const camera = stage.combatCamera(firstView, dir, victimHeight, [attacker, victim], target);

  const cannon = makeCannon();
  const size = 1.25;
  const muzzle = cannon.userData.muzzle * size;
  const brace = start.clone().addScaledVector(dir, -0.13); // la tour s'arc-boute avant de tirer
  const height = 0.41; // le milieu du torse, sous la collerette
  cannon.position.set(0, height, 0);
  cannon.scale.set(size, size, 0.001);
  cannon.visible = false;
  const hatch = makeHatch();
  hatch.position.y = height;
  hatch.scale.setScalar(0.001);
  a.add(cannon, hatch);

  faceOff(duel);
  await clock.wait(0.3);
  // Le torse s'ouvre, puis le canon en sort.
  await clock.tween(0.22, (k) => { hatch.scale.set(1, 1, visible(k)); }, ease.out);
  sound.move();
  await clock.tween(0.26, (k) => hatch.userData.open(k));
  cannon.visible = true;
  sound.move();
  await clock.tween(0.42, (k) => { cannon.scale.z = visible(k * size); cannon.position.z = 0.2 * k; a.position.lerpVectors(start, brace, k); }, ease.back);

  // La mèche brûle.
  const fuseAt = brace.clone().addScaledVector(dir, 0.22).setY(height + 0.16);
  sound.fuse(0.5);
  flinch(duel);
  for (let i = 0; i < 6; i++) {
    fx.spark(fuseAt, UP, 0xffc060, 4, 1);
    await clock.wait(0.08);
  }

  // Feu !
  const mouth = brace.clone().addScaledVector(dir, 0.2 + muzzle).setY(height);
  const impact = target.clone().addScaledVector(dir, -0.2 - CANNONBALL).setY(Math.min(height, victimHeight * 0.6));
  const ball = makeCannonball();
  ball.position.copy(mouth);
  const flying = fx.addShard(ball, 0.34);
  sound.cannon();
  stage.flash(mouth);
  stage.shake(0.12);
  fx.spark(mouth, dir, 0xffa040, 46, 4.5);
  fx.smoke(mouth, dir, 18, 2.6);
  clock.tween(0.09, (k) => { // recul
    cannon.position.z = 0.2 - 0.14 * k;
    a.position.copy(brace).addScaledVector(dir, -0.12 * k);
    a.rotation.x = -0.13 * k;
  }, ease.out).then(() => clock.tween(0.5, (k) => {
    cannon.position.z = 0.06 + 0.14 * k;
    a.position.copy(brace).addScaledVector(dir, -0.12 * (1 - k));
    a.rotation.x = -0.13 * (1 - k);
  }));

  const range = mouth.distanceTo(impact);
  const flight = 0.07 + range * 0.085;
  camera.pan(target.clone().sub(firstView), flight + 0.12);
  await clock.tween(flight, (k) => {
    ball.position.lerpVectors(mouth, impact, k);
    ball.position.y += Math.sin(k * Math.PI) * range * 0.035;
  }, ease.linear);

  sound.thud();
  fx.spark(impact, dir, 0xffb65c, 50, 4);
  fx.smoke(impact, dir, 8, 0.8);
  stage.flash(impact);
  stage.shake(0.11);
  await breakVictim(duel, { cut: 0.35, crush: true, push: 2.3, count: 26 });
  flying.v.copy(dir).multiplyScalar(2.2).setY(1.6);
  flying.w.set(dir.z, 0, -dir.x).multiplyScalar(12);
  flying.free = true;

  await clock.wait(0.45);
  await clock.tween(0.25, (k) => { cannon.position.z = 0.2 * (1 - k); cannon.scale.z = visible((1 - k) * size); });
  cannon.visible = false;
  await clock.tween(0.16, (k) => hatch.userData.open(1 - k));
  await clock.tween(0.12, (k) => hatch.scale.set(1, 1, visible(1 - k)));
  a.remove(cannon, hatch);
  a.rotation.x = 0;
  camera.release();
}

// ---------- Fou : il sort son arbalète, vise et tire ----------

async function crossbowAttack(duel) {
  const { stage, attacker, victim, a, start, target, dir, side, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  const firstView = start.clone().addScaledVector(dir, 0.9);
  const camera = stage.combatCamera(firstView, dir, HEIGHT.b, [attacker, victim], target);
  const hand = side.dot(camera.position) > 0 ? 1 : -1;

  const bow = makeCrossbow();
  const bolt = makeBolt();
  bolt.position.set(0, 0.05, 0.08);
  bow.add(bolt);
  bow.userData.draw(0);
  bow.scale.setScalar(0.001);
  const robe = new Vector3(0, 0.42, 0.05);
  const held = new Vector3(hand * 0.1, 0.8, 0.36);
  a.add(bow);

  faceOff(duel);
  await clock.wait(0.35);

  // Il la tire de sa robe, puis arme la corde.
  sound.draw();
  bow.rotation.set(0.9, 0, 0);
  await clock.tween(0.45, (k) => {
    bow.scale.setScalar(visible(Math.min(1, k * 1.7) * 1.15));
    bow.position.lerpVectors(robe, held, k);
    bow.rotation.x = 0.9 - 1.25 * k;
  });
  sound.cock();
  await clock.tween(0.28, (k) => { bow.userData.draw(k); bolt.position.z = 0.08 - 0.04 * k; });

  // Il vise : la pointe cherche la cible, puis s'immobilise.
  flinch(duel);
  const impact = target.clone().addScaledVector(dir, -0.2).setY(victimHeight * 0.6);
  const muzzle = start.clone().addScaledVector(dir, held.z).setY(held.y);
  const aim = Math.atan2(muzzle.y - impact.y, muzzle.distanceTo(impact));
  await clock.tween(0.55, (k) => {
    const sway = (1 - k) * Math.sin(k * 9);
    bow.rotation.x = lerp(-0.35, aim, Math.min(1, k * 1.5)) + sway * 0.06;
    bow.rotation.y = -Math.atan2(held.x, start.distanceTo(target)) * k + sway * 0.09;
    a.rotation.x = 0.1 * k;
  }, ease.linear);
  await clock.wait(0.28);

  // Tir.
  stage.scene.updateMatrixWorld();
  fx.held.attach(bolt);
  const from = bolt.position.clone();
  sound.twang();
  stage.shake(0.03);
  clock.tween(0.05, (k) => bow.userData.draw(1 - k), ease.linear);
  clock.tween(0.32, (k) => { const kick = Math.sin(k * Math.PI); bow.position.z = held.z - 0.09 * kick; a.rotation.x = 0.1 * (1 - k) - 0.07 * kick; }, ease.out);
  const streak = new Object3D();
  streak.userData = { base: -0.03, tip: 0.03 };
  bolt.add(streak);
  fx.follow(streak, [0.7, 0.62, 0.45]);
  const range = from.distanceTo(impact);
  const flight = 0.06 + range * 0.05;
  camera.pan(target.clone().sub(firstView), flight + 0.1);
  const stuck = impact.clone().addScaledVector(dir, -0.06);
  await clock.tween(flight, (k) => { bolt.position.lerpVectors(from, stuck, k); bolt.position.y += Math.sin(k * Math.PI) * range * 0.02; }, ease.linear);
  fx.follow(null);

  // Le carreau se plante et vibre ; la fissure gagne, puis tout éclate.
  sound.thud();
  fx.spark(impact, dir.clone().negate(), 0xffd9a0, 22, 2.4);
  stage.shake(0.05);
  const { v } = duel;
  const tilt = v.rotation.x;
  const yaw = bolt.rotation.y;
  await clock.tween(0.3, (k) => {
    const tremble = Math.sin(k * 34) * (1 - k);
    bolt.rotation.y = yaw + tremble * 0.07;
    v.rotation.x = tilt - 0.05 + tremble * 0.03;
  }, ease.linear);
  sound.hit(false);
  stage.flash(impact);
  stage.shake(0.09);
  const flying = fx.addShard(bolt, 0.2);
  await breakVictim(duel, { cut: 0.5, crush: true, push: 1.6, count: 22 });
  flying.v.copy(dir).multiplyScalar(-0.6).setY(2.4);
  flying.w.copy(side).multiplyScalar(9);
  flying.free = true;

  await clock.wait(0.4);
  const back = bow.position.clone();
  const angle = bow.rotation.x;
  await clock.tween(0.3, (k) => {
    bow.position.lerpVectors(back, robe, k);
    bow.rotation.x = lerp(angle, 0.9, k);
    bow.scale.setScalar(visible((1 - k) * 1.15));
  });
  a.remove(bow);
  a.rotation.x = 0;
  camera.release();
}

// ---------- Fou, de près : trop près pour tirer, il cogne avec la crosse ----------

async function stockAttack(duel) {
  const { stage, attacker, victim, a, v, start, target, dir, side, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  const stand = target.clone().addScaledVector(dir, -0.98);
  const camera = stage.combatCamera(target, dir, victimHeight, [attacker, victim]);
  const hand = side.dot(camera.position) > 0 ? 1 : -1;

  // Tenue par l'avant : la crosse suit le +y du pivot. Tangage -90° = en joue, 0 = crosse en l'air, +90° = crosse devant.
  const rig = new Group();
  rig.rotation.order = 'YXZ';
  const bow = makeCrossbow();
  const bolt = makeBolt();
  bolt.position.set(0, 0.05, 0.04);
  bow.add(bolt);
  bow.userData.draw(1);
  bow.scale.setScalar(1.2);
  bow.rotation.x = Math.PI / 2;
  bow.position.y = 0.12;
  rig.add(bow);
  rig.userData = { base: 0.2, tip: 0.6 };

  // Les mains quittent la prise de tir (détente et fût) pour empoigner l'avant de l'arbalète, comme un manche.
  // height : place sur l'axe de la crosse ; hold : 0 = prise de tir, 1 = poing fermé, l'avant-bras vers le fou.
  rig.updateMatrixWorld(true);
  const fists = ['rear', 'front'].map((name) => {
    const mesh = bow.userData.hands[name];
    rig.attach(mesh);
    return { mesh, aim: mesh.position.clone(), turn: mesh.quaternion.clone(), height: mesh.position.y, hold: 0 };
  });
  const [rear, front] = fists;
  const chest = new Vector3();
  const clench = new Object3D();
  clench.rotation.order = 'YXZ';
  const grip = () => {
    chest.set(0, 0.62, 0).sub(rig.position).applyQuaternion(rig.quaternion.clone().invert());
    for (const { mesh, aim, turn, height, hold } of fists) {
      const rise = Math.atan2(chest.y - height, Math.hypot(chest.x, chest.z));
      clench.rotation.set(Math.max(-0.6, Math.min(0.6, rise)), Math.atan2(-chest.x, -chest.z), 0);
      mesh.quaternion.slerpQuaternions(turn, clench.quaternion, hold);
      mesh.position.set(lerp(aim.x, 0, hold), height, lerp(aim.z, 0, hold));
      mesh.scale.setScalar(lerp(1.2, 1.35, hold));
    }
  };
  rig.scale.setScalar(0.001);
  a.add(rig);
  const pose = ([y, z, pitch, yaw]) => { rig.position.set(hand * 0.28, y, z); rig.rotation.set(pitch, hand * yaw, 0); grip(); };
  const move = (from, to) => (k) => pose(from.map((x, i) => lerp(x, to[i], k)));
  const robe = [0.45, 0.05, -1.0, 0];
  const aiming = [0.78, 0.12, -Math.PI / 2, -0.25];

  faceOff(duel);
  sound.draw();
  clock.tween(0.45, (k) => { a.position.lerpVectors(start, stand, k); });
  await clock.tween(0.45, (k) => { move(robe, aiming)(k); rig.scale.setScalar(visible(Math.min(1, k * 1.7))); });
  flinch(duel);

  // En joue… mais le carreau touche presque la cible. Il penche la tête, réfléchit.
  await clock.wait(0.35);
  await clock.tween(0.3, (k) => { a.rotation.z = hand * 0.13 * Math.sin(k * Math.PI); }, ease.linear);
  a.rotation.z = 0;

  // La main arrière relève la crosse, l'autre sert de pivot ; le carreau tombe.
  stage.scene.updateMatrixWorld();
  fx.held.attach(bolt);
  const dropped = fx.addShard(bolt, 0.12);
  dropped.v.copy(side).multiplyScalar(hand * 0.7).setY(1.3);
  dropped.w.set(5, 2, 4);
  dropped.free = true;
  bow.userData.draw(0);
  sound.cock();
  const upright = [0.74, 0.16, -0.1, 0];
  const [rearAim, frontAim] = [rear.height, front.height];
  await clock.tween(0.36, (k) => {
    rear.hold = front.hold = k;
    front.height = lerp(frontAim, -0.03, k);
    move(aiming, upright)(k);
  });

  // Elle glisse ensuite le long du fût jusqu'à l'autre : il tient l'arbalète à deux mains par l'avant.
  await clock.tween(0.24, (k) => { rear.height = lerp(rearAim, 0.12, k); pose(upright); });
  sound.thud();
  const wide = [0.74, 0.12, 0.7, 1.15];
  await clock.tween(0.3, (k) => { move(upright, wide)(k); a.rotation.y = duel.facing + hand * 0.35 * k; });

  /** Un coup : la crosse part de from, touche en hit et finit en to ; la cible bascule du côté opposé. */
  const lean = v.rotation.x;
  let tilt = 0;
  const blow = async (from, hit, to, swayTo, twist) => {
    const [y0, y1] = twist;
    sound.swing(false);
    fx.follow(rig, [0.4, 0.28, 0.14]);
    await clock.tween(0.12, (k) => { move(from, hit)(k); a.rotation.y = duel.facing + hand * lerp(y0, y1, k); a.rotation.x = 0.1 * k; }, ease.in);
    const spot = target.clone().addScaledVector(dir, -0.2).setY(victimHeight * 0.62);
    sound.thud();
    fx.spark(spot, side.clone().multiplyScalar(hand * Math.sign(swayTo)), victim.color === 'w' ? 0xffe2b0 : 0xff9a6a, 20, 2.6);
    stage.shake(0.05);
    const first = tilt;
    tilt = swayTo;
    clock.tween(0.2, (k) => { v.rotation.z = hand * lerp(first, tilt, k); v.rotation.x = lerp(v.rotation.x, lean - 0.06, k); }, ease.out);
    await clock.tween(0.14, move(hit, to), ease.out);
    fx.follow(null);
    await clock.wait(0.07);
  };
  const left = [0.7, 0.14, 1.25, -1.15];
  await blow(wide, [0.72, 0.2, 1.4, -0.2], left, -0.24, [0.35, -0.1]);
  await blow(left, [0.72, 0.2, 1.4, -0.35], [0.74, 0.14, 1.1, 0.7], 0.22, [-0.1, 0.1]);

  // Le dernier, par-dessus la tête.
  const high = [1.08, 0.08, -0.75, -0.1];
  await clock.tween(0.3, (k) => { move([0.74, 0.14, 1.1, 0.7], high)(k); a.rotation.y = duel.facing + hand * 0.1 * (1 - k); a.rotation.x = lerp(0.1, -0.18, k); });
  await clock.wait(0.1);
  sound.swing(true);
  fx.follow(rig, [0.5, 0.34, 0.16]);
  const down = [Math.max(0.62, victimHeight * 0.75), 0.24, 1.3, -0.33];
  await clock.tween(0.12, (k) => { move(high, down)(k); a.rotation.x = lerp(-0.18, 0.2, k); }, ease.in);
  const impact = target.clone().addScaledVector(dir, -0.15).setY(victimHeight * 0.75);
  sound.thud();
  sound.hit(false);
  fx.spark(impact, dir, 0xffb65c, 40, 3.4);
  stage.flash(impact);
  stage.shake(0.1);
  await breakVictim(duel, {
    cut: 0.4, crush: true, push: 1.2,
    follow: () => clock.tween(0.12, move(down, [0.55, 0.26, 1.75, -0.33]), ease.out).then(() => fx.follow(null)),
  });

  await clock.wait(0.35);
  const ending = [0.55, 0.26, 1.75, -0.33];
  await clock.tween(0.38, (k) => { move(ending, robe)(k); a.rotation.x = 0.2 * (1 - k); rig.scale.setScalar(visible(1 - Math.max(0, k * 2 - 1))); });
  a.remove(rig);
  a.rotation.x = 0;
  camera.release();
}

// ---------- Dame : elle déploie son éventail d'acier et le lance ----------

async function fanAttack(duel) {
  const { stage, attacker, victim, a, start, target, dir, side, facing, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  const firstView = start.clone().addScaledVector(dir, 0.9);
  const camera = stage.combatCamera(firstView, dir, HEIGHT.q, [attacker, victim], target);
  const hand = side.dot(camera.position) > 0 ? 1 : -1;

  const arm = new Group(); // la main et l'éventail qu'elle tient
  const glove = gauntlet();
  glove.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  glove.position.set(0, -0.02, -0.02);
  const fan = makeFan();
  fan.userData.open(0);
  arm.add(glove, fan);
  arm.scale.setScalar(0.001);
  arm.rotation.order = 'YXZ';
  a.add(arm);
  const low = new Vector3(hand * 0.3, 0.55, 0.12);
  const front = new Vector3(hand * 0.34, 0.8, 0.3);
  const wound = new Vector3(hand * 0.46, 0.92, -0.12);
  const thrown = new Vector3(hand * 0.12, 0.88, 0.46);

  faceOff(duel);
  await clock.wait(0.35);
  sound.draw();
  await clock.tween(0.32, (k) => { arm.scale.setScalar(visible(Math.min(1, k * 1.6) * 1.15)); arm.position.lerpVectors(low, front, k); arm.rotation.y = hand * 0.95 * k; }, ease.out);

  // D'un coup sec, il s'ouvre devant elle ; elle s'évente deux fois.
  sound.fan();
  await clock.tween(0.24, (k) => fan.userData.open(k), ease.back);
  await clock.tween(0.62, (k) => {
    arm.rotation.x = Math.sin(k * Math.PI * 4) * 0.28;
    a.rotation.z = Math.sin(k * Math.PI * 2) * 0.045;
  }, ease.linear);
  a.rotation.z = 0;

  // Pirouette, éventail à plat, et lancer.
  flinch(duel);
  sound.swing(false);
  await clock.tween(0.5, (k) => {
    a.rotation.y = facing - hand * Math.PI * 2 * k;
    arm.position.lerpVectors(front, wound, Math.sin(k * Math.PI / 2));
    arm.rotation.x = 1.45 * Math.min(1, k * 1.6);
    arm.rotation.y = hand * 0.95 * (1 - k);
  }, ease.inOut);
  a.rotation.y = facing;
  await clock.tween(0.1, (k) => { arm.position.lerpVectors(wound, thrown, k); a.rotation.x = 0.13 * k; }, ease.in);

  stage.scene.updateMatrixWorld();
  const disc = new Group();
  arm.localToWorld(disc.position.set(0, 0, 0));
  disc.rotation.order = 'YXZ';
  disc.rotation.y = facing;
  fx.held.add(disc);
  arm.remove(fan);
  const blade = new Group(); // l'éventail tourne à plat autour de son milieu
  fan.rotation.set(Math.PI / 2, 0, 0);
  fan.position.set(0, 0, -0.2);
  fan.scale.setScalar(1.15);
  blade.add(fan);
  const wake = new Object3D();
  wake.rotation.z = Math.PI / 2;
  wake.userData = { base: -0.62, tip: 0.3 };
  disc.add(blade, wake);

  const from = disc.position.clone();
  const cutAt = target.clone().setY(victimHeight * 0.56);
  const beyond = target.clone().addScaledVector(dir, 1.5).setY(victimHeight * 0.56 + 0.12);
  const range = from.distanceTo(cutAt);
  const flight = 0.12 + range * 0.075;
  camera.pan(target.clone().sub(firstView), flight + 0.1);
  fx.follow(wake, [0.3, 0.19, 0.14]);
  sound.whirl(flight + 0.3);
  clock.tween(0.3, (k) => { a.rotation.x = 0.13 * (1 - k); arm.scale.setScalar(visible((1 - k) * 1.15)); });
  const tilt = hand * 0.2;
  await clock.tween(flight, (k) => {
    disc.position.lerpVectors(from, cutAt, k);
    disc.rotation.z = tilt * k;
    blade.rotation.y = k * flight * 34;
  }, ease.linear);
  a.remove(arm);

  // Il traverse la cible sans ralentir ; elle ne s'en aperçoit qu'après.
  sound.hit(false);
  fx.spark(cutAt, side, 0xffe2a8, 40, 3);
  stage.flash(cutAt.clone().addScaledVector(dir, -0.3));
  stage.shake(0.04);
  const spun = blade.rotation.y;
  clock.tween(0.22, (k) => {
    disc.position.lerpVectors(cutAt, beyond, k);
    blade.rotation.y = spun + k * 7;
  }, ease.linear).then(() => {
    fx.follow(null);
    const falling = fx.addShard(disc, 0.3);
    falling.v.copy(dir).multiplyScalar(2.6).setY(0.6);
    falling.w.set(1.5, 14, 1);
    falling.free = true;
  });
  await breakVictim(duel, { cut: 0.94, clean: true });

  await clock.wait(0.55);
  a.rotation.x = 0;
  camera.release();
}

// ---------- Roi : il abat son sceptre à deux mains, comme une masse ----------

async function maceAttack(duel) {
  const { stage, attacker, victim, a, start, target, dir, side, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  const stand = target.clone().addScaledVector(dir, -1);
  const camera = stage.combatCamera(target, dir, HEIGHT.k, [attacker, victim]);
  const hand = side.dot(camera.position) > 0 ? 1 : -1;
  const mace = makeMace();
  mace.rotation.order = 'YXZ';
  mace.scale.setScalar(0.001);
  a.add(mace);
  /** Pose de l'arme : hauteur et avancée des mains, tangage ; le lacet ramène la tête de la masse dans l'axe. */
  const pose = ([y, z, pitch]) => { mace.position.set(hand * 0.31, y, z); mace.rotation.set(pitch, -hand * 0.3, 0); };
  const move = (from, to) => (k) => pose(from.map((x, i) => lerp(x, to[i], k)));
  const rest = [0.72, 0.24, 0.12];
  const raised = [1.32, 0.2, -1.0];
  const contact = [victimHeight - 0.12, 0.3, 1.36];
  const crushed = [victimHeight * 0.42 + 0.02, 0.3, 1.6];
  pose(rest);

  sound.draw();
  faceOff(duel);
  await clock.tween(0.45, (k) => { mace.scale.setScalar(visible(k)); a.position.lerpVectors(start, stand, k); }, ease.back);
  a.position.copy(stand);
  await clock.wait(0.1);

  // Il se hausse et lève la masse, lentement : la cible a le temps de comprendre.
  flinch(duel);
  await clock.tween(0.55, (k) => { move(rest, raised)(k); a.rotation.x = -0.17 * k; a.position.y = 0.1 * k; });
  await clock.wait(0.2);

  sound.swing(true);
  fx.follow(mace, [0.42, 0.28, 0.11]);
  await clock.tween(0.13, (k) => { move(raised, contact)(k); a.rotation.x = lerp(-0.17, 0.16, k); a.position.y = 0.1 * (1 - k); }, ease.in);

  // La cible s'aplatit sous le choc avant d'éclater.
  const top = target.clone().setY(victimHeight);
  sound.thud();
  sound.hit(true);
  fx.spark(top, UP, 0xffcf6a, 40, 3.4);
  stage.flash(top.clone().addScaledVector(dir, -0.3));
  stage.shake(0.15);
  const { v } = duel;
  const lean = v.rotation.x;
  await clock.tween(0.075, (k) => {
    move(contact, crushed)(k);
    v.rotation.x = lean * (1 - k);
    v.scale.set(1 + 0.42 * k, 1 - 0.56 * k, 1 + 0.42 * k);
  }, ease.linear);
  fx.follow(null);
  for (let i = 0; i < 8; i++) {
    const out = new Vector3(Math.sin(i * Math.PI / 4), 0.1, Math.cos(i * Math.PI / 4));
    fx.smoke(target.clone().addScaledVector(out, 0.3).setY(0.08), out, 2, 2.2);
  }
  // Le sol tremble : les pièces voisines sursautent.
  for (const p of stage.pieces.values()) {
    const d = p.mesh.position.distanceTo(target);
    if (p === attacker || p === victim || d > 2.6) continue;
    clock.wait(d * 0.035).then(() => clock.tween(0.24, (k) => { p.mesh.position.y = Math.sin(k * Math.PI) * 0.15 * (1 - d / 3.2); }, ease.linear))
      .then(() => { p.mesh.position.y = 0; });
  }
  await breakVictim(duel, { cut: 0.6, crush: true, push: 0.7, count: 28 });

  await clock.wait(0.3);
  await clock.tween(0.4, (k) => { move(crushed, rest)(k); a.rotation.x = 0.16 * (1 - k); });
  await clock.tween(0.2, (k) => mace.scale.setScalar(visible(1 - k)));
  a.remove(mace);
  a.rotation.x = 0;
  camera.release();
}

// ---------- Dame, de près : trois coupes, l'éventail se referme, la cible se défait ----------

async function sliceAttack(duel) {
  const { stage, attacker, victim, a, start, target, dir, side, facing, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  const stand = target.clone().addScaledVector(dir, -0.98);
  const camera = stage.combatCamera(target, dir, Math.max(victimHeight, 1.1), [attacker, victim]);
  const hand = side.dot(camera.position) > 0 ? 1 : -1;

  const plane = new Group(); // hauteur et inclinaison de la coupe
  const arm = new Group();
  arm.rotation.order = 'YXZ';
  const glove = gauntlet();
  glove.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  glove.position.set(0, -0.02, -0.02);
  const fan = makeFan();
  fan.userData.open(0);
  arm.add(glove, fan);
  arm.userData = { base: -0.1, tip: 0.5 };
  arm.scale.setScalar(0.001);
  plane.add(arm);
  a.add(plane);

  // [hauteur, inclinaison, x, z, tangage, lacet]
  const pose = ([y, tilt, x, z, pitch, yaw]) => {
    plane.position.y = y;
    plane.rotation.z = hand * tilt;
    arm.position.set(hand * x, 0, z);
    arm.rotation.set(pitch, hand * yaw, 0);
  };
  const move = (from, to) => (k) => pose(from.map((x, i) => lerp(x, to[i], k)));
  const front = [0.8, 0, 0.34, 0.3, 0, 0.95];
  const flat = Math.PI / 2;
  const cuts = [{ height: 0.76, tilt: 0.24 }, { height: 0.53, tilt: -0.26 }, { height: 0.3, tilt: 0.2 }];
  // Coupes alternées : de la droite vers la gauche, puis retour.
  const ends = cuts.map(({ height, tilt }, i) => {
    const outer = [height * victimHeight, tilt, 0.4, 0.22, flat, 1.35];
    const inner = [height * victimHeight, tilt, -0.3, 0.26, flat, -1.3];
    return i % 2 ? [inner, outer] : [outer, inner];
  });

  faceOff(duel);
  sound.draw();
  clock.tween(0.42, (k) => { a.position.lerpVectors(start, stand, k); });
  await clock.tween(0.42, (k) => { pose(front); arm.scale.setScalar(visible(Math.min(1, k * 1.6) * 1.15)); }, ease.out);
  sound.fan();
  await clock.tween(0.24, (k) => fan.userData.open(k), ease.back);
  await clock.wait(0.22);
  flinch(duel);

  let last = front;
  for (const [i, [from, to]] of ends.entries()) {
    const way = i % 2 ? 1 : -1;
    await clock.tween(i ? 0.1 : 0.26, move(last, from));
    sound.swing(false);
    fx.follow(arm, [0.42, 0.26, 0.2]);
    const height = cuts[i].height * victimHeight;
    clock.wait(0.07).then(() => {
      sound.hit(false);
      fx.spark(target.clone().addScaledVector(dir, -0.18).setY(height), side.clone().multiplyScalar(hand * way), 0xffe2a8, 16, 2.6);
      stage.shake(0.03);
    });
    await clock.tween(0.14, (k) => { move(from, to)(k); a.rotation.y = facing + hand * way * 0.3 * Math.sin(k * Math.PI); }, ease.inOut);
    fx.follow(null);
    last = to;
  }

  // Elle se détourne déjà ; la cible tient encore debout.
  const calm = [0.82, 0, 0.36, 0.24, 0, 0.5];
  await clock.tween(0.42, (k) => { move(last, calm)(k); a.rotation.y = facing + hand * 0.85 * k; });
  await clock.wait(0.16);
  sound.fan();
  await clock.tween(0.15, (k) => fan.userData.open(1 - k), ease.in);
  sound.cock();

  // L'éventail claque : les tranches glissent l'une après l'autre, en partant du haut.
  const slices = cutUp(duel, cuts.map(({ height, tilt }) => ({
    normal: UP.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(side, -Math.sin(hand * tilt)),
    point: new Vector3(0, height * victimHeight, 0),
  })), cuts.length + 1).sort((p, q) => q.home.y - p.home.y);
  slices.forEach(({ shard, home }, i) => {
    const bottom = i === slices.length - 1;
    // Chaque tranche descend la pente de la coupe qui la porte.
    const slope = side.clone().multiplyScalar(-hand * Math.sign(cuts[Math.min(i, cuts.length - 1)].tilt));
    shard.radius = 0.1;
    clock.wait(i * 0.13).then(() => clock.tween(0.24, (k) => {
      if (!bottom) shard.mesh.position.copy(home).addScaledVector(slope, 0.17 * k).setY(home.y - 0.035 * k);
    }, ease.in)).then(() => {
      shard.v.copy(bottom ? dir : slope).multiplyScalar(bottom ? 0.4 : 1.25).setY(bottom ? 0.4 : -0.2);
      shard.w.copy(new Vector3().crossVectors(UP, bottom ? dir : slope)).multiplyScalar(bottom ? 2.2 : 5);
      shard.life += 0.5;
      shard.free = true;
      if (!bottom) clock.wait(0.2).then(() => sound.thud());
    });
  });
  await clock.wait(1.05);
  fx.smoke(target.clone().setY(0.1), UP, 6, 0.4);
  await clock.tween(0.25, (k) => arm.scale.setScalar(visible((1 - k) * 1.15)));
  a.remove(plane);
  a.rotation.x = 0;
  camera.release();
}

// ---------- Tour, de près : elle verse de l'huile bouillante du haut de ses remparts ----------

async function oilAttack(duel) {
  const { stage, attacker, victim, a, v, start, target, dir, facing, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  // Face à plus grand qu'elle, la tour s'étire pour dominer sa cible.
  const stretch = Math.max(1, (victimHeight + 0.16) / HEIGHT.r);
  const wall = HEIGHT.r * stretch;
  const camera = stage.combatCamera(target, dir, wall + 0.75, [attacker, victim]);
  const grow = (k) => { a.scale.set(1 - 0.06 * (stretch - 1) * k, lerp(1, stretch, k), 1 - 0.06 * (stretch - 1) * k); };

  faceOff(duel);
  sound.move();
  await clock.tween(0.42, grow, ease.back);

  // Le chaudron émerge entre les créneaux et s'avance au bord.
  const pot = makeCauldron();
  pot.rotation.order = 'YXZ';
  pot.rotation.y = facing;
  pot.scale.setScalar(0.001);
  fx.held.add(pot);
  const spot = (along, y) => start.clone().addScaledVector(dir, along).setY(y);
  const inside = spot(0.19, wall - 0.12);
  const above = spot(0.19, wall + 0.24);
  const edge = spot(0.46, wall + 0.2);
  sound.draw();
  await clock.tween(0.36, (k) => { pot.scale.setScalar(visible(Math.min(1, 0.5 + k * 0.5))); pot.position.lerpVectors(inside, above, k); }, ease.back);
  const steam = () => fx.smoke(pot.position.clone().addScaledVector(dir, -0.18), UP, 2, 0.8);
  steam();
  await clock.tween(0.36, (k) => { pot.position.lerpVectors(above, edge, k); a.rotation.x = 0.07 * k; });
  steam();

  // La cible lève les yeux : trop tard.
  flinch(duel);
  await clock.wait(0.18);
  await clock.tween(0.32, (k) => { pot.rotation.x = 1.15 * k; });

  // Le filet d'huile : un tube dont on découvre puis efface les anneaux.
  const top = target.clone().addScaledVector(dir, 0.02).setY(victimHeight * 0.96);
  const curve = new QuadraticBezierCurve3(edge.clone(), edge.clone().addScaledVector(dir, 0.42).setY(edge.y + 0.02), top);
  const RINGS = 26;
  const SIDES = 10;
  const stream = new Mesh(new TubeGeometry(curve, RINGS, 0.05, SIDES), oil);
  stream.castShadow = true;
  const flow = (from, to) => stream.geometry.setDrawRange(Math.round(from * RINGS) * SIDES * 6, Math.round((to - from) * RINGS) * SIDES * 6);
  flow(0, 0);
  fx.held.add(stream);
  sound.pour(1.25);
  await clock.tween(0.2, (k) => { flow(0, k); pot.rotation.x = 1.15 + 0.2 * k; }, ease.in);

  // Elle nappe la cible de haut en bas ; le plan de coupe suit le front de l'huile.
  const front = new Plane(new Vector3(0.12, 1, 0.09).normalize(), -victimHeight);
  const coatMaterial = oil.clone();
  coatMaterial.clippingPlanes = [front];
  const coat = new Mesh(pieceGeometry(victim.type), coatMaterial);
  coat.scale.set(1.045, 1.012, 1.045);
  v.add(coat);
  const puddle = makePuddle();
  puddle.position.copy(target).setY(0.011);
  puddle.scale.setScalar(0.001);
  fx.held.add(puddle);
  sound.sizzle(1.9);
  let next = 0;
  const lean = v.rotation.x;
  await clock.tween(0.85, (k) => {
    front.constant = -lerp(victimHeight + 0.05, -0.12, k);
    pot.rotation.x = 1.35 + 0.55 * k;
    pot.userData.surface.scale.setScalar(visible(1 - k));
    puddle.scale.setScalar(visible(Math.max(0, k - 0.55) * 1.6));
    v.rotation.z = Math.sin(k * 60) * 0.018;
    if (k > next) {
      next += 0.11;
      fx.smoke(target.clone().setY(victimHeight * (1 - k * 0.6)), UP, 2, 0.9);
      fx.spark(top, UP, 0xc8761c, 5, 1.5);
    }
  }, ease.linear);
  clock.tween(0.22, (k) => flow(k, 1), ease.in).then(() => { fx.held.remove(stream); stream.geometry.dispose(); });
  clock.tween(0.4, (k) => { pot.rotation.x = lerp(1.9, 0, k); });

  // Elle bout, tremble de plus en plus, puis cède.
  await clock.tween(0.55, (k) => {
    v.rotation.z = Math.sin(k * 75) * (0.02 + 0.045 * k);
    v.rotation.x = lean * (1 - k);
    puddle.scale.setScalar(0.72 + 0.28 * k);
    coatMaterial.emissiveIntensity = 0.4 + 0.9 * k;
    if (k > next - 1) { next += 0.25; fx.smoke(target.clone().setY(victimHeight * 0.7), UP, 3, 1); }
  }, ease.linear);
  stage.flash(target.clone().setY(victimHeight * 0.5));
  stage.shake(0.06);
  sound.thud();
  victim.materials = [oil, victim.materials[1]]; // les morceaux restent huileux
  fx.smoke(target.clone().setY(victimHeight * 0.5), UP, 10, 1.4);
  await breakVictim(duel, { cut: 0.8, crush: true, push: 0.5, count: 22 });
  coatMaterial.dispose();

  await clock.tween(0.45, (k) => {
    pot.position.lerpVectors(edge, inside, k);
    pot.scale.setScalar(visible(1 - Math.max(0, k * 2 - 1)));
    a.rotation.x = 0.07 * (1 - k);
  });
  fx.held.remove(pot);
  clock.tween(0.5, (k) => puddle.scale.setScalar(visible(1 - k))).then(() => fx.held.remove(puddle));
  await clock.tween(0.3, (k) => grow(1 - k));
  a.scale.setScalar(1);
  a.rotation.x = 0;
  camera.release();
}

const ATTACKS = { p: swordAttack, n: hoofAttack, b: crossbowAttack, r: cannonAttack, q: fanAttack, k: maceAttack };
/** Variantes quand la cible est sur une case voisine. */
const CLOSE_ATTACKS = { b: stockAttack, q: sliceAttack, r: oilAttack };
