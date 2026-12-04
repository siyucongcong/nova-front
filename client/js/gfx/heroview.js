// First-person views of the five heroes that joined the Vanguard. Each is the ViewModel (viewmodel.js) with the hero's own
// arms, weapon and hand weapon, plus what that weapon does on its own: a bolt to work, a pump to rack, barrels to spin, a
// second pistol in the other hand. The Ravager's beast form has no weapon at all: two clawed arms, moved by hand (BeastView).
//
// What a view animates comes in with the frame state as st.k, written by the hero's kit (game/heroes.js):
//   bolt 0..1      sniper: the bolt is being worked          pump 0..1   shotgun: the fore-end is being racked
//   shell 0..1     shotgun: a shell is going in              spin 0..1   minigun: how fast the barrels turn
//   firing         minigun: rounds are leaving               reload 0..1 pistols: both guns are down for fresh magazines
//   cloak 1..0     pistols: cloaked, and how much of the cloak's time is left (-1: not cloaked)
//   claw { t, side, heavy }, slam, roar, leap (each 0..1 or -1)          the beast's arms
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { damp, clamp } from '/shared/util.js';
import { ViewModel, armMeshes } from './viewmodel.js';
import { GUNS, HERO_LOOK, partsOf } from './heroassets.js';
import { poseArm, shoulderOf } from './characters.js';
import { comfort } from '../comfort.js';
import { ViewCloak } from './viewcloak.js';

const seg = (p, a, b) => { const k = clamp((p - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const bump = (p, a, b, c, d) => seg(p, a, b) - seg(p, c, d);      // up between a and b, down again between c and d
const NONE = Object.freeze({});
const _mv = new THREE.Vector3(), _mq = new THREE.Quaternion();

/** The view for a hero (the plain ViewModel for the Vanguard, and for anybody whose files are missing). */
export function makeView(game, id, team) {
  const chars = game.soldiers.assets, look = HERO_LOOK[id], W = chars.heroWeapons || {};
  if (!look || !chars[id] || !look.gun || !W[look.gun]) return new ViewModel(game.gfx, game.T, team, chars, id === 'vanguard' ? {} : { noShield: true });
  const opt = { tpl: chars[id], gun: W[look.gun].fp, G: GUNS[look.gun], noShield: true };
  if (look.melee && W[look.melee]) { opt.melee = partsOf(W[look.melee].fp); opt.meleeGrip = look.melee === 'wrench' ? 0.03 : 0.05; }
  const C = { sniper: SniperView, shotgun: ShotgunView, minigun: MinigunView, pistol: PistolView }[look.gun] || ViewModel;
  return new C(game.gfx, game.T, team, chars, opt);
}
export function makeBeastView(game, team) { return game.soldiers.assets.beast ? new BeastView(game.gfx, team, game.soldiers.assets) : null; }

// ---------------------------------------------------------------- 猎隼: bolt-action rifle behind a scope
class SniperView extends ViewModel {
  constructor(...a) { super(...a); this.shown = true; this.gp = [0, 0, 0, 0, 0, 0]; this.thrown = true; }
  setVisible(v) { this.shown = v; this.root.visible = v && !(this.adsT > 0.93); }
  update(dt, st, camera) {
    const k = st.k || NONE, b = k.bolt >= 0 ? k.bolt : -1, gp = this.gp;
    // working the bolt: the rifle comes off the shoulder a little and rolls while the hand is on the handle
    const lift = b >= 0 ? bump(b, 0.08, 0.3, 0.72, 0.95) : 0, back = b >= 0 ? bump(b, 0.3, 0.48, 0.55, 0.74) : 0;
    gp[0] = 0.004 * lift; gp[1] = -0.012 * lift; gp[2] = 0.012 * back; gp[3] = 0.045 * lift; gp[4] = 0; gp[5] = -0.16 * lift;
    st.gp = gp;
    super.update(dt, st, camera);
    const bolt = this.parts.bolt;
    if (bolt) { bolt.position.z = 0.062 * back; bolt.rotation.z = -0.9 * (b >= 0 ? bump(b, 0.16, 0.3, 0.74, 0.88) : 0); }
    if (b >= 0 && b < 0.3) this.thrown = false;
    if (b >= 0.46 && !this.thrown) { this.thrown = true; this.brassOut(); }
    // through the scope the rifle itself is not drawn: the scope picture is an overlay (HeroGame)
    this.root.visible = this.shown && !(this.adsT > 0.93);
  }
}

// ---------------------------------------------------------------- 狂兽: pump-action shotgun
class ShotgunView extends ViewModel {
  constructor(...a) { super(...a); this.gp = [0, 0, 0, 0, 0, 0]; this.lh = [0, 0, 0]; this.thrown = true; }
  update(dt, st, camera) {
    const k = st.k || NONE, p = k.pump >= 0 ? k.pump : -1, sh = k.shell >= 0 ? k.shell : -1, gp = this.gp, lh = this.lh;
    const rack = p >= 0 ? bump(p, 0.1, 0.42, 0.5, 0.86) : 0;
    gp.fill(0); lh.fill(0);
    lh[2] = 0.085 * rack; gp[3] = 0.03 * rack; gp[5] = -0.05 * rack; gp[2] = 0.008 * rack;
    const up = k.loading ?? (sh >= 0 ? 1 : 0);
    if (up > 0.002) {    // a shell at a time: the gun is rolled onto its side, the support hand feeds the loading port
      const feed = sh >= 0 ? bump(sh, 0.1, 0.5, 0.56, 0.9) : 0;
      gp[0] -= 0.03 * up; gp[1] += 0.035 * up; gp[3] += 0.16 * up; gp[4] += 0.2 * up; gp[5] -= 0.7 * up + (sh >= 0 ? 0.04 * Math.sin(Math.min(1, sh / 0.56) * Math.PI) : 0);
      lh[1] -= (0.035 * (1 - feed) + 0.02) * up; lh[2] += (0.2 - 0.04 * feed) * up;
    }
    st.gp = gp; st.lh = lh;
    super.update(dt, st, camera);
    if (p >= 0 && p < 0.2) this.thrown = false;
    if (p >= 0.4 && !this.thrown) { this.thrown = true; this.brassOut(); }
  }
}

// ---------------------------------------------------------------- 火神: rotary machine gun
class MinigunView extends ViewModel {
  constructor(...a) { super(...a); this.gp = [0, 0, 0, 0, 0, 0]; this.ang = 0; this.shakeT = 0; }
  update(dt, st, camera) {
    const k = st.k || NONE, spin = k.spin || 0, gp = this.gp;
    this.ang += dt * 46 * spin; this.shakeT += dt * 61;
    const v = (k.firing ? 0.0016 : 0.0005 * spin) * comfort.weaponBob;      // the gun shakes in the hands, the picture does not
    gp[0] = Math.sin(this.shakeT * 1.7) * v; gp[1] = Math.sin(this.shakeT * 2.3 + 1) * v; gp[2] = 0; gp[3] = Math.sin(this.shakeT * 1.3) * v * 2; gp[4] = 0; gp[5] = Math.sin(this.shakeT * 2.9) * v * 3;
    if (k.reload >= 0) {      // a fresh belt: the gun is lowered and tipped onto its side while the box is changed
      const r = k.reload, down = bump(r, 0, 0.14, 0.82, 1), jolt = bump(r, 0.3, 0.36, 0.38, 0.48) + bump(r, 0.6, 0.66, 0.68, 0.78);
      gp[1] -= 0.2 * down + 0.012 * jolt; gp[2] += 0.04 * down; gp[3] -= 0.5 * down; gp[5] += 0.5 * down;
    }
    st.gp = gp;
    super.update(dt, st, camera);
    if (this.parts.spin) this.parts.spin.rotation.z = this.ang;
  }
}

// ---------------------------------------------------------------- 幽影: a suppressed pistol in each hand
// The right hand is the ViewModel's own gun. The left one is a second copy of the arms, posed as the mirror image, with a
// second pistol; its place on screen is the right one's, mirrored.
function mirrorPose(root, T) {
  root.updateMatrixWorld(true);
  const bones = []; root.traverse((o) => { if (o.isBone) bones.push(o); });
  const world = new Map(), want = new Map();
  for (const b of bones) world.set(b.name, b.getWorldQuaternion(new THREE.Quaternion()));
  const other = (n) => (n.includes('Left') ? n.replace('Left', 'Right') : n.includes('Right') ? n.replace('Right', 'Left') : n);
  for (const b of bones) {
    const o = other(b.name), w = world.get(o), bo = T.bindQ.get(o), bb = T.bindQ.get(b.name);
    if (!w || !bo || !bb) continue;
    const d = w.clone().multiply(bo.clone().invert());        // how far the other side's bone is turned out of its bind pose …
    d.set(d.x, -d.y, -d.z, d.w);                               // … mirrored left <-> right …
    want.set(b.name, d.multiply(bb));                          // … and put on this one
  }
  for (const b of bones) { const t = want.get(b.name); if (!t) continue; const pq = b.parent && b.parent.isBone ? want.get(b.parent.name) : null; b.quaternion.copy(pq ? pq.clone().invert().multiply(t) : t); }
  const hips = bones.find((b) => b.name.endsWith('Hips')); if (hips) hips.position.x *= -1;
}

class PistolView extends ViewModel {
  constructor(gfx, T, team, chars, opt) {
    super(gfx, T, team, chars, opt);
    const tpl = this.tpl, gl = (this.gunL = new THREE.Group()); this.root.add(gl);
    this.slideL = new THREE.Group(); gl.add(this.slideL);
    for (const name in opt.gun) for (const p of opt.gun[name]) (name === 'slide' ? this.slideL : gl).add(new THREE.Mesh(p.geometry, p.material));
    const body = SkeletonUtils.clone(tpl.scene); this._pose(body); mirrorPose(body, tpl);
    const arms = armMeshes(body); for (const m of arms.Right) m.visible = false;
    this._dress(body);
    const S = new THREE.Matrix4().makeScale(-1, 1, 1);
    body.matrixAutoUpdate = false; body.matrix.copy(S).multiply(tpl.rifleModel).multiply(S).invert(); gl.add(body);
    this.flashL = this.flash.clone(); this.flashL.position.copy(this.flash.position); gl.add(this.flashL); this.flashL.visible = false;
    this.kickL = 0; this.kickVL = 0; this.flashTL = 0; this.slideT = 0; this.slideTL = 0; this.gp = [0, 0, 0, 0, 0, 0];
    // under the cloak his own hands, pistols and blade are glass with a blue light running over it (viewcloak.js)
    this.cloak = new ViewCloak(this.root, this.brass.map((b) => b.m));
  }
  setVisible(v) { super.setVisible(v); if (!v) this.cloak.clear(); }
  dispose() { super.dispose(); this.cloak.dispose(); }
  fire(o) {
    if (o && o.left) {
      this.kickVL += 1.15 * this.kickK; this.flashTL = 0.05; this.flashL.rotation.z = Math.random() * 6.28; this.flashL.scale.setScalar((0.75 + Math.random() * 0.6) * this.flashS); this.slideTL = 0.07;
      const b = this.brass[this.brassI++ % this.brass.length];
      this.gunL.localToWorld(b.m.position.copy(this.ejectP)); this.root.worldToLocal(b.m.position);
      b.v.set(0.9 + Math.random() * 0.6, 0.9 + Math.random() * 0.5, 0.2 + Math.random() * 0.3); b.t = 0; b.m.visible = true;
    } else { super.fire(o); this.slideT = 0.07; }
  }
  muzzleWorld(out, camera, left) {
    if (!left) return super.muzzleWorld(out, camera);
    const m = super.muzzleWorld(out, camera);             // the right one's, mirrored across the view
    _mv.copy(m).sub(camera.position).applyQuaternion(_mq.copy(camera.quaternion).invert()); _mv.x = -_mv.x;
    return out.copy(_mv).applyQuaternion(camera.quaternion).add(camera.position);
  }
  update(dt, st, camera) {
    const k = st.k || NONE, r = k.reload >= 0 ? k.reload : -1, gp = this.gp;
    // fresh magazines: both pistols drop out of the picture, muzzles up, and come back
    const down = r >= 0 ? bump(r, 0, 0.22, 0.7, 1) : 0;
    gp[0] = 0; gp[1] = -0.26 * down; gp[2] = 0.05 * down; gp[3] = 0.75 * down; gp[4] = 0; gp[5] = 0;
    st.gp = gp; st.hideL = true;
    const kick0 = this.kick;
    super.update(dt, st, camera);
    const g = this.gun, gl = this.gunL, a = this.adsT, kz = 0.035 - a * 0.012, kr = 0.045 - a * 0.022;
    this.kickVL += (-this.kickL * 260 - this.kickVL * 26) * dt; this.kickL += this.kickVL * dt;
    gl.position.set(-g.position.x, g.position.y, g.position.z + (this.kickL - this.kick) * kz);
    gl.rotation.set(g.rotation.x + (this.kickL - this.kick) * kr, -g.rotation.y, -g.rotation.z);
    gl.visible = st.melee < 0;                                   // the blade is in that hand for a moment
    this.flashTL -= dt; this.flashL.visible = this.flashTL > 0;
    this.slideT -= dt; this.slideTL -= dt;
    if (this.parts.slide) this.parts.slide.position.z = this.slideT > 0 ? 0.022 : 0;
    this.slideL.position.z = this.slideTL > 0 ? 0.022 : 0;
    // (the light is dimmer at night: the renderer's exposure runs from 0.6 by day to 0.95 in the dark)
    this.cloak.update(dt, k.cloak >= 0, k.cloak >= 0 ? k.cloak : 1, st.time, a, 1 - 0.6 * clamp((this.gfx.renderer.toneMappingExposure - 0.6) / 0.35, 0, 1));
    void kick0;
  }
}

// ---------------------------------------------------------------- 狂兽, transformed: two clawed arms
// Only the forearms and hands of the beast model are drawn. The body is hung in front of the view camera so that the eye
// sits above and a little in front of the shoulders; each hand is sent to a point in view space and the arm follows
// (two-bone IK), elbows out.
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const REST = { Left: V(-0.36, -0.36, -0.62), Right: V(0.36, -0.36, -0.62) };
export class BeastView {
  constructor(gfx, team, chars) {
    this.gfx = gfx; this.root = new THREE.Group(); gfx.viewScene.add(this.root); this.root.visible = false;
    const tpl = (this.tpl = chars.beast), mats = tpl.teamMats[team], body = (this.body = SkeletonUtils.clone(tpl.scene));
    armMeshes(body);
    body.traverse((o) => { if (o.isSkinnedMesh && o.userData.src) o.material = mats.get(o.userData.src) || o.material; });
    this.b = {}; body.traverse((o) => { if (o.isBone) this.b[o.name.slice(9)] = o; });
    const sh = tpl.bindP.get('mixamorigLeftArm');
    this.eye = V(0, sh.y + 0.3, sh.z + 0.16);                                   // character space
    body.matrixAutoUpdate = false; body.matrix.makeRotationY(Math.PI).multiply(new THREE.Matrix4().makeTranslation(-this.eye.x, -this.eye.y, -this.eye.z));
    this.root.add(body);
    this.hand = { Left: REST.Left.clone(), Right: REST.Right.clone() }; this.bob = 0; this.land = 0; this.swayX = 0; this.swayY = 0;
    this.t1 = V(0, 0, 0); this.t2 = V(0, 0, 0); this.t3 = V(0, 0, 0); this.t4 = V(0, 0, 0); this.a = V(0, 0, 0); this.f = V(0, 0, 0); this.pole = V(0, 0, 0);
  }
  setVisible(v) { this.root.visible = v; }
  dispose() { this.root.removeFromParent(); this.root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose(); }); }
  fire() {} shieldHit() {} brassOut() {}
  landKick(v) { this.land = Math.min(0.1, v * 0.008); }
  muzzleWorld(out, camera) { return out.set(0, -0.15, -1.1).applyQuaternion(camera.quaternion).add(camera.position); }

  // where a hand should be (view space) for everything the beast can be doing; S = 'Left' | 'Right', m = -1 | 1
  _target(S, m, st, k, out) {
    const moving = st.onGround ? Math.min(1, st.speed / 6) : 0, sw = Math.sin(this.bob + (m > 0 ? 0 : Math.PI));
    out.copy(REST[S]);
    out.y += sw * 0.05 * moving * comfort.weaponBob + Math.sin(st.time * 1.6 + m) * 0.008 - this.land; out.z += sw * 0.09 * moving * comfort.weaponBob;
    out.x += this.swayX * 0.3; out.y += this.swayY * 0.25;
    if (!st.onGround) { out.y += 0.1; out.x += m * 0.08; }
    const c = k.claw;
    if (c && c.t >= 0) {
      const p = c.t;
      if (c.heavy) {             // both arms come down from above the head
        const up = bump(p, 0, 0.3, 0.42, 0.6), dn = seg(p, 0.3, 0.5) - seg(p, 0.75, 1);
        out.x += -m * 0.14 * (up + dn); out.y += 0.62 * up - 0.14 * dn; out.z += 0.16 * up - 0.28 * dn;
      } else if ((c.side > 0) === (m > 0)) {      // one arm rakes across the picture
        const wind = bump(p, 0, 0.22, 0.26, 0.4), cut = seg(p, 0.24, 0.5), back = seg(p, 0.62, 1);
        out.x += m * 0.3 * wind - m * 0.82 * cut * (1 - back); out.y += 0.3 * wind + (0.16 - 0.34 * cut) * cut * (1 - back) * 1.4; out.z -= 0.22 * Math.sin(Math.min(1, cut) * Math.PI) * (1 - back);
      } else { out.x += m * 0.07; out.y -= 0.05; }
    }
    if (k.slam >= 0) { const up = bump(k.slam, 0, 0.25, 0.32, 0.45), dn = seg(k.slam, 0.28, 0.45) - seg(k.slam, 0.75, 1); out.x += -m * 0.16 * (up + dn); out.y += 0.7 * up - 0.3 * dn; out.z += 0.2 * up - 0.2 * dn; }
    if (k.roar >= 0) { const o = bump(k.roar, 0, 0.2, 0.7, 1); out.x += m * 0.42 * o; out.y += 0.2 * o; out.z += 0.22 * o; }
    if (k.leap >= 0) { const o = bump(k.leap, 0, 0.15, 0.8, 1); out.x -= m * 0.08 * o; out.y += 0.34 * o; out.z -= 0.26 * o; }
    return out;
  }
  update(dt, st, camera) {
    this.root.quaternion.copy(camera.quaternion); this.gfx.viewCamera.quaternion.copy(camera.quaternion);
    const k = st.k || NONE;
    this.bob += dt * (st.sprint ? 11 : 8) * (st.onGround ? Math.min(1, st.speed / 6) : 0);
    this.land = damp(this.land, 0, 8, dt);
    this.swayX = damp(this.swayX, clamp(-st.dYaw * 1.6, -0.08, 0.08), 8, dt); this.swayY = damp(this.swayY, clamp(st.dPitch * 1.6, -0.06, 0.06), 8, dt);
    for (const S of ['Left', 'Right']) {
      const m = S === 'Left' ? -1 : 1, tgt = this._target(S, m, st, k, this.t1), h = this.hand[S];
      h.x = damp(h.x, tgt.x, 26, dt); h.y = damp(h.y, tgt.y, 26, dt); h.z = damp(h.z, tgt.z, 26, dt);
      // view space -> character space, then two-bone IK from the shoulder with the elbow out and down
      const A = this.tpl.arms[S], H = this.t2.set(this.eye.x - h.x, this.eye.y + h.y, this.eye.z - h.z), Sh = shoulderOf(this.b, this.body, S, this.t3);
      const d = this.t4.subVectors(H, Sh), L = clamp(d.length(), 0.08, (A.armLen + A.foreLen) * 0.995); d.normalize();
      const ca = clamp((A.armLen * A.armLen + L * L - A.foreLen * A.foreLen) / (2 * A.armLen * L), -1, 1), sa = Math.sqrt(1 - ca * ca);
      const pole = this.pole.set(-m * 0.9, -0.55, -0.25); pole.addScaledVector(d, -pole.dot(d)).normalize();
      this.a.copy(d).multiplyScalar(ca).addScaledVector(pole, sa).normalize();
      this.f.copy(d).multiplyScalar(L).addScaledVector(this.a, -A.armLen).normalize();
      poseArm(this.tpl, this.b, this.body, S, this.a, this.f, 1);
    }
  }
}
