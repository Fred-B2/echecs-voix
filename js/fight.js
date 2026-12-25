// Chorégraphie des prises : chaque type de pièce a son arme et sa façon de frapper.
import { Group, Mesh, Vector3 } from '../vendor/three.js';
import { ease } from './clock.js';
import { HEIGHT, makeWeapon, pieceGeometry } from './pieces.js';
import { shatter } from './shatter.js';

const UP = new Vector3(0, 1, 0);

// Poses [tangage, lacet] de l'arme ; cut : orientation de l'entaille (0 = verticale, 1 = horizontale).
const STYLE = {
  p: { from: [-0.6, -0.9], hit: [1.35, -0.05], to: [2.0, 0.7], cut: 0.6 },
  n: { from: [-1.1, -0.3], hit: [1.3, 0.05], to: [2.1, 0.25], cut: 0.25, leap: true },
  b: { from: [0.35, -1.7], hit: [1.35, -0.05], to: [1.75, 1.0], cut: 0.8 },
  r: { from: [-1.35, 0.1], hit: [1.35, 0.25], to: [1.6, 0.27], cut: 0.35, heavy: true, crush: true },
  q: { from: [1.5, -1.5], hit: [1.5, 0.1], to: [1.5, 0.5], cut: 1, spin: true },
  k: { from: [-1.5, 0.15], hit: [1.3, 0.25], to: [1.95, 0.3], cut: 0.15, heavy: true },
};

const turn = (from, to) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * attacker / victim : objets { mesh, type, color } de la scène.
 * Se termine quand l'attaquant est prêt à prendre la case ; les éclats finissent de retomber seuls.
 */
export async function fight(stage, attacker, victim) {
  const { clock, fx, sound } = stage;
  const style = STYLE[attacker.type];
  const a = attacker.mesh;
  const v = victim.mesh;
  const start = a.position.clone();
  const target = v.position.clone();
  const dir = target.clone().sub(start).setY(0).normalize();
  const side = new Vector3().crossVectors(UP, dir);
  const facing = turn(a.rotation.y, Math.atan2(dir.x, dir.z));
  const height = HEIGHT[attacker.type];
  const victimHeight = HEIGHT[victim.type];
  const stand = target.clone().addScaledVector(dir, -0.95);
  if (style.leap) stand.y = 0.5;

  const camera = stage.combatCamera(target, dir, victimHeight);
  // L'arme apparaît dans la main la plus proche de la caméra (1 = main droite).
  const hand = side.dot(camera.position) > 0 ? -1 : 1;
  const rig = new Group();
  rig.rotation.order = 'YXZ';
  rig.position.set(-0.34 * hand, Math.max(0.42, height * 0.5), 0.14);
  const weapon = makeWeapon(attacker.type);
  rig.add(weapon);
  rig.scale.setScalar(0.001);
  a.add(rig);
  const pose = ([p, y]) => rig.rotation.set(p, y * hand, 0);
  const blend = (from, to) => (k) => pose([from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k]);
  const rest = [0.35, -0.15];
  pose(rest);

  sound.draw();
  const yaw = a.rotation.y;
  clock.tween(0.4, (k) => rig.scale.setScalar(Math.max(0.001, k)), ease.back);
  clock.tween(0.4, (k) => { a.rotation.y = yaw + (facing - yaw) * k; });

  // La cible se retourne pour faire face.
  const victimYaw = v.rotation.y;
  const victimFacing = turn(victimYaw, Math.atan2(-dir.x, -dir.z));
  clock.tween(0.45, (k) => { v.rotation.y = victimYaw + (victimFacing - victimYaw) * k; });
  await clock.wait(0.35);

  // Approche.
  const distance = start.distanceTo(stand);
  await clock.tween(0.28 + distance * 0.075, (k) => {
    a.position.lerpVectors(start, stand, k);
    if (style.leap) a.position.y = stand.y * k + Math.sin(k * Math.PI) * 0.75;
    else a.position.y = Math.abs(Math.sin(k * Math.PI * Math.max(1, Math.round(distance)))) * 0.05;
    a.rotation.x = Math.sin(k * Math.PI) * (style.leap ? -0.3 : 0.12);
  });

  // Armé : l'attaquant se cambre, la cible recule.
  clock.tween(0.3, (k) => { v.rotation.x = -0.14 * k; v.position.copy(target).addScaledVector(dir, 0.05 * k); }, ease.out);
  await clock.tween(style.heavy ? 0.42 : 0.28, (k) => {
    blend(rest, style.from)(k);
    a.rotation.x = -0.16 * k;
  }, ease.out);
  await clock.wait(0.07);

  // Coup.
  sound.swing(style.heavy);
  fx.follow(weapon);
  const strikeTime = style.spin ? 0.3 : 0.12;
  await clock.tween(strikeTime, (k) => {
    blend(style.from, style.hit)(k);
    a.rotation.x = -0.16 + 0.36 * k;
    if (style.spin) a.rotation.y = facing + k * Math.PI * 2 * hand;
    if (style.leap) a.position.y = stand.y - 0.25 * k;
  }, ease.in);
  if (style.spin) a.rotation.y = facing;

  // Impact.
  const impact = target.clone().addScaledVector(dir, -0.16).setY(victimHeight * 0.58);
  sound.hit(style.heavy);
  fx.spark(impact, side, 0xffb65c, style.heavy ? 60 : 38, style.heavy ? 4 : 3.2);
  stage.flash(impact);
  stage.shake(style.heavy ? 0.11 : 0.06);

  const local = (vec) => vec.clone().applyQuaternion(v.quaternion.clone().invert());
  const normal = side.clone().multiplyScalar(Math.sqrt(1 - style.cut ** 2) * 0.95).addScaledVector(UP, style.cut + 0.12).normalize();
  const cuts = [{ normal: local(normal), point: new Vector3(0, victimHeight * 0.55, 0) }];
  const materials = [...victim.materials, stage.insideMaterial(victim.color)];
  const shards = shatter(pieceGeometry(victim.type), cuts, style.crush ? 24 : 18).map((part) => {
    const mesh = new Mesh(part.geometry, materials);
    mesh.castShadow = true;
    mesh.quaternion.copy(v.quaternion);
    mesh.position.copy(part.center).applyQuaternion(v.quaternion).add(v.position);
    return { shard: fx.addShard(mesh, part.extent), upper: part.upper, home: mesh.position.clone() };
  });
  stage.removePiece(victim);
  stage.embers();

  // Bref ralenti : la moitié tranchée glisse le long de la lame, puis tout éclate.
  clock.slow = 0.12;
  const slide = new Vector3().crossVectors(normal, dir).normalize();
  if (slide.y > 0) slide.negate();
  if (Math.abs(slide.y) < 0.2) slide.copy(dir);
  await clock.tween(0.018);
  clock.slow = 0.55;
  clock.tween(0.16, blend(style.hit, style.to), ease.out).then(() => fx.follow(null));
  await clock.tween(style.crush ? 0.03 : 0.13, (k) => {
    for (const s of shards) if (s.upper) s.shard.mesh.position.copy(s.home).addScaledVector(slide, 0.16 * k).addScaledVector(normal, 0.05 * k);
  }, ease.out);
  clock.slow = 1;

  sound.shatter();
  const center = target.clone().setY(victimHeight * 0.4);
  for (const { shard } of shards) {
    const out = shard.mesh.position.clone().sub(center);
    shard.v.copy(out).multiplyScalar(style.crush ? 4.4 : 3)
      .addScaledVector(dir, 0.9 + Math.random() * 1.5)
      .add(new Vector3((Math.random() - 0.5) * 1.6, 0.9 + Math.random() * 1.9, (Math.random() - 0.5) * 1.6));
    shard.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(15);
    shard.free = true;
  }
  fx.spark(center, dir, victim.color === 'w' ? 0xffe2b0 : 0xff7a4a, 26, 2);

  await clock.tween(0.42, (k) => { a.rotation.x = 0.2 * (1 - k); });
  await clock.wait(0.12);

  // L'arme disparaît.
  const last = [rig.rotation.x, rig.rotation.y * hand];
  await clock.tween(0.22, (k) => { blend(last, rest)(k); rig.scale.setScalar(Math.max(0.001, 1 - k)); });
  a.remove(rig);
  a.rotation.x = 0;
  camera.release();
}
