// Chorégraphie des prises : épée, coup de sabot du cavalier, boulet de canon de la tour, couronne boomerang du roi.
import { CubicBezierCurve3, Group, Mesh, Object3D, QuadraticBezierCurve3, Vector3 } from '../vendor/three.js';
import { ease } from './clock.js';
import {
  CANNONBALL, CROWN_Y, HEIGHT, bareKingGeometry, crownGeometry, gauntlet, makeCannon, makeCannonball, makeHatch, makeLeg,
  makeWeapon, pieceGeometry,
} from './pieces.js';
import { shatter } from './shatter.js';

const UP = new Vector3(0, 1, 0);

// Poses [tangage, lacet] de l'épée ; cut : orientation de l'entaille (0 = verticale, 1 = horizontale).
const SWORD = {
  p: { from: [-0.6, -0.9], hit: [1.35, -0.05], to: [2.0, 0.7], cut: 0.6 },
  b: { from: [0.35, -1.7], hit: [1.35, -0.05], to: [1.75, 1.0], cut: 0.8 },
  q: { from: [1.5, -1.5], hit: [1.5, 0.1], to: [1.5, 0.5], cut: 1, spin: true },
};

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
  const attack = { n: hoofAttack, r: cannonAttack, k: crownAttack }[attacker.type] || swordAttack;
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

/**
 * Remplace la cible par ses morceaux : bref ralenti sur l'entaille, puis tout éclate.
 * push : force transmise vers l'arrière ; follow : fin du geste de l'attaquant, jouée pendant le ralenti.
 */
async function breakVictim({ stage, victim, v, target, dir, side, victimHeight }, { cut, crush = false, push = 1, count = crush ? 24 : 18, follow = () => {} }) {
  const { clock, fx, sound } = stage;
  const local = (vec) => vec.clone().applyQuaternion(v.quaternion.clone().invert());
  const normal = side.clone().multiplyScalar(Math.sqrt(1 - cut ** 2) * 0.95).addScaledVector(UP, cut + 0.12).normalize();
  const cuts = [{ normal: local(normal), point: new Vector3(0, victimHeight * 0.55, 0) }];
  const materials = [...victim.materials, stage.insideMaterial(victim.color)];
  const shards = shatter(pieceGeometry(victim.type), cuts, count).map((part) => {
    const mesh = new Mesh(part.geometry, materials);
    mesh.castShadow = true;
    mesh.quaternion.copy(v.quaternion);
    mesh.position.copy(part.center).applyQuaternion(v.quaternion).add(v.position);
    return { shard: fx.addShard(mesh, part.extent), upper: part.upper, home: mesh.position.clone() };
  });
  stage.removePiece(victim);
  stage.embers();

  const slide = new Vector3().crossVectors(normal, dir).normalize();
  if (slide.y > 0) slide.negate();
  if (Math.abs(slide.y) < 0.2) slide.copy(dir);
  clock.slow = 0.12;
  await clock.tween(0.018);
  clock.slow = 0.55;
  follow();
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

// ---------- Pion, fou, dame : l'épée ----------

async function swordAttack(duel) {
  const { stage, attacker, victim, a, start, target, dir, side, facing, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  const style = SWORD[attacker.type];
  const stand = target.clone().addScaledVector(dir, -0.95);
  const camera = stage.combatCamera(target, dir, victimHeight, [attacker, victim]);
  // L'arme apparaît dans la main la plus proche de la caméra (1 = main droite).
  const hand = side.dot(camera.position) > 0 ? -1 : 1;
  const rig = new Group();
  rig.rotation.order = 'YXZ';
  rig.position.set(-0.34 * hand, Math.max(0.42, HEIGHT[attacker.type] * 0.5), 0.14);
  const weapon = makeWeapon(attacker.type);
  rig.add(weapon);
  rig.scale.setScalar(0.001);
  a.add(rig);
  const blend = (from, to) => (k) => rig.rotation.set(lerp(from[0], to[0], k), lerp(from[1], to[1], k) * hand, 0);
  const rest = [0.35, -0.15];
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
    blend(rest, style.from)(k);
    a.rotation.x = -0.16 * k;
  }, ease.out);
  await clock.wait(0.07);

  sound.swing(false);
  fx.follow(weapon);
  await clock.tween(style.spin ? 0.3 : 0.12, (k) => {
    blend(style.from, style.hit)(k);
    a.rotation.x = -0.16 + 0.36 * k;
    if (style.spin) a.rotation.y = facing + k * Math.PI * 2 * hand;
  }, ease.in);
  if (style.spin) a.rotation.y = facing;

  const impact = target.clone().addScaledVector(dir, -0.16).setY(victimHeight * 0.58);
  sound.hit(false);
  fx.spark(impact, side, 0xffb65c, 38, 3.2);
  stage.flash(impact);
  stage.shake(0.06);
  await breakVictim(duel, {
    cut: style.cut,
    follow: () => clock.tween(0.16, blend(style.hit, style.to), ease.out).then(() => fx.follow(null)),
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

// ---------- Roi : sa couronne part en boomerang et revient sur sa tête ----------

async function crownAttack(duel) {
  const { stage, attacker, victim, a, start, target, dir, side, facing, victimHeight } = duel;
  const { clock, fx, sound } = stage;
  const camera = stage.combatCamera(target, dir, HEIGHT.k, [attacker, victim]);
  const hand = side.dot(camera.position) > 0 ? 1 : -1; // main du côté de la caméra

  // Le roi se retrouve tête nue ; sa couronne devient un objet à part.
  a.geometry = bareKingGeometry();
  const crown = new Mesh(crownGeometry(), attacker.materials);
  crown.castShadow = true;
  crown.position.y = CROWN_Y;
  const glove = gauntlet();
  glove.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  glove.scale.setScalar(0.001);
  a.add(crown, glove);

  faceOff(duel);
  await clock.wait(0.35);

  // La main vient saisir la couronne, puis l'arme en arrière.
  const reach = new Vector3(hand * 0.42, 0.85, 0.1);
  const grip = new Vector3(hand * 0.27, CROWN_Y, 0);
  const cocked = new Vector3(hand * 0.52, CROWN_Y + 0.02, -0.28);
  const thrown = new Vector3(hand * 0.3, CROWN_Y - 0.12, 0.42);
  await clock.tween(0.3, (k) => { glove.scale.setScalar(visible(Math.min(1, k * 1.8) * 1.35)); glove.position.lerpVectors(reach, grip, k); }, ease.out);
  sound.draw();
  const hold = new Vector3(-hand * 0.27, 0, 0);
  const carry = (from, to) => (k) => {
    glove.position.lerpVectors(from, to, k);
    crown.position.copy(glove.position).add(hold);
  };
  flinch(duel);
  await clock.tween(0.42, (k) => {
    carry(grip, cocked)(k);
    crown.position.y += Math.sin(k * Math.PI) * 0.26; // passe au-dessus de la tête
    glove.position.y = crown.position.y;
    a.rotation.x = -0.15 * k;
    a.rotation.y = facing - hand * 0.5 * k;
  });
  await clock.wait(0.1);
  sound.swing(true);
  await clock.tween(0.12, (k) => {
    carry(cocked, thrown)(k);
    a.rotation.x = lerp(-0.15, 0.16, k);
    a.rotation.y = facing - hand * 0.5 * (1 - k);
  }, ease.in);

  // Vol : une boucle, de la main à la cible, puis derrière elle et retour par l'autre côté.
  stage.scene.attach(crown);
  const wake = new Object3D(); // largeur de la traînée
  wake.rotation.z = Math.PI / 2;
  wake.userData = { base: -0.5, tip: 0.24 };
  const disc = new Group();
  fx.held.add(disc);
  disc.position.copy(crown.position);
  disc.rotation.order = 'YXZ';
  disc.rotation.y = facing;
  crown.position.set(0, 0, 0);
  crown.rotation.set(0, 0, 0);
  disc.add(crown, wake);
  const near = side.clone().multiplyScalar(hand);
  const point = (along, across, y) => target.clone().addScaledVector(dir, along).addScaledVector(near, across).setY(y);
  const from = disc.position.clone();
  const impact = point(-0.12, 0, victimHeight * 0.56);
  const home = start.clone().setY(CROWN_Y);
  const out = new QuadraticBezierCurve3(from, point(-0.65, 0.55, (from.y + impact.y) / 2 + 0.05), impact);
  const back = new CubicBezierCurve3(impact, point(1.9, -0.5, impact.y + 0.1), point(0.5, -2.1, CROWN_Y + 0.1), home.clone().setY(CROWN_Y + 0.24));
  let spin = 0;
  const fly = (curve, turns, lean) => {
    const first = spin;
    return (k) => {
      curve.getPoint(k, disc.position);
      spin = first + turns * Math.PI * 2 * k;
      crown.rotation.y = spin;
      disc.rotation.z = hand * lean(k);
    };
  };

  fx.follow(wake, [0.75, 0.5, 0.16]);
  sound.whirl(1);
  clock.tween(0.25, (k) => { glove.scale.setScalar(visible((1 - k) * 1.35)); a.rotation.x = 0.16 * (1 - k); });
  await clock.tween(0.26, fly(out, 2, (k) => 0.35 * k), ease.linear);

  sound.hit(false);
  fx.spark(impact, near, 0xffcf6a, 46, 3.4);
  stage.flash(impact);
  stage.shake(0.07);
  const comeback = clock.tween(0.95, fly(back, 6, (k) => 0.35 * (1 - k)), ease.linear);
  await Promise.all([comeback, breakVictim(duel, { cut: 0.97, push: 1.1 })]);
  fx.follow(null);

  // Elle retombe bien droite sur la tête du roi.
  const top = disc.position.y;
  await clock.tween(0.16, (k) => { disc.position.y = lerp(top, CROWN_Y, k); }, ease.in);
  sound.ding();
  fx.spark(home, UP, 0xffe09a, 14, 1.2);
  fx.held.remove(disc);
  a.remove(glove);
  a.geometry = pieceGeometry('k');
  await clock.tween(0.26, (k) => {
    const squash = Math.sin(k * Math.PI) * 0.05;
    a.scale.set(1 + squash, 1 - squash, 1 + squash);
  });
  a.scale.setScalar(1);
  a.rotation.x = 0;
  camera.release();
}
