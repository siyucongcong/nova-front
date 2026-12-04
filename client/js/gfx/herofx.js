// What the heroes' abilities look like on the battlefield: turrets and drones (which travel as soldiers in the snapshot but
// are drawn here), energy barriers, beacons, rockets and missiles, grapple ropes, the marked dagger, and the bursts of
// particles that go with roars, blinks, pulses and transformations.
//
// Particles are the game's own (fx.js: fx.smoke / fx.glow). Kept few and solid on purpose: big faint translucent quads are
// what costs frame rate.
import * as THREE from 'three';
import { TEAMS, FLAG } from '/shared/config.js';
import { KIND } from '/shared/heroes.js';
import { clamp, damp } from '/shared/util.js';
import { partsOf } from './heroassets.js';
import { sides, SIDE } from '../sides.js';
import { PUFF } from './puffs.js';
import { rayTank } from '../game/player.js';
import { soldierHit } from '../game/kit.js';

const rr = (a, b) => a + Math.random() * (b - a);
const puff = () => PUFF + ((Math.random() * 3) | 0);
const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, -1);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
// glow colours per side (HDR: these go through the bloom)
const GLOW = [[0.5, 1.5, 3.0], [3.0, 0.9, 0.4]];

const BARRIER_VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const BARRIER_FRAG = /* glsl */`
uniform float uTime, uHit, uHp, uBorn; uniform vec3 uColor; uniform vec2 uSize, uHitP;
varying vec2 vUv;
float hex(vec2 p) { p.x *= 1.1547; p.y += mod(floor(p.x), 2.0) * 0.5; p = abs(fract(p) - 0.5); return abs(max(p.x * 1.5 + p.y, p.y * 2.0) - 1.0); }
void main() {
  vec2 p = vUv * uSize;
  float line = smoothstep(0.14, 0.0, hex(p * 2.4));
  float edge = max(smoothstep(0.1, 0.0, min(vUv.x, 1.0 - vUv.x) * uSize.x), smoothstep(0.08, 0.0, (1.0 - vUv.y) * uSize.y));
  float foot = smoothstep(0.25, 0.0, vUv.y * uSize.y);
  float scan = 0.5 + 0.5 * sin(vUv.y * 46.0 - uTime * 3.0);
  float rip = uHit * smoothstep(0.4, 0.0, abs(distance(p, uHitP) - (1.0 - uHit) * 2.4));
  float a = (0.07 + line * 0.3 + edge * 0.7 + foot * 0.35 + scan * 0.03 + rip * 0.9) * mix(0.5, 1.0, uHp);
  a *= step(vUv.y, uBorn);                                                          // it rises out of the ground
  a *= 1.0 - (1.0 - uHp) * 0.4 * step(0.6, fract(uTime * 11.0 + vUv.y * 3.0));      // and flickers when it is nearly gone
  gl_FragColor = vec4(uColor * (0.55 + line * 1.0 + edge * 1.6 + rip * 2.2), a);
}`;

export class HeroFx {
  constructor(game) {
    this.g = game; this.scene = game.gfx.scene; this.W = (game.soldiers.assets && game.soldiers.assets.heroWeapons) || {};
    this.devs = new Map(); this.building = new Map(); this.barriers = new Map(); this.beacons = []; this.rockets = []; this.missiles = []; this.ropes = new Map(); this.marks = new Map(); this.empTanks = new Map();
    this.hideDev = -1; this.frame = 0; this.time = 0; this.accT = 0;
    this.ropeGeo = new THREE.CylinderGeometry(0.011, 0.011, 1, 5); this.ropeMat = new THREE.MeshStandardMaterial({ color: 0x20201c, roughness: 0.8 });
    this.own = this._rope(); this.own.visible = false;
    this.lampGeo = new THREE.SphereGeometry(0.035, 8, 6); this.lampMat = [SIDE.ally, SIDE.foe].map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.6), fog: false }));      // [own side, the other side]
    this.beaconGeo = new THREE.OctahedronGeometry(0.16); this.ringGeo = new THREE.RingGeometry(0.97, 1, 72); this.ringGeo.rotateX(-Math.PI / 2);
    this.box = new THREE.BoxGeometry(1, 1, 1); this.plain = new THREE.MeshStandardMaterial({ color: 0x3a4046, roughness: 0.6, metalness: 0.5 });
    // shock waves: flat rings that run out over the ground (a band that is brightest at its leading edge); eight at a time
    const wg = (this.waveGeo = new THREE.RingGeometry(0.84, 1, 72, 3)); wg.rotateX(-Math.PI / 2);
    const P = wg.attributes.position, col = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { const k = clamp((Math.hypot(P.getX(i), P.getZ(i)) - 0.84) / 0.16, 0, 1), v = k * k * (k > 0.97 ? 0.6 : 1); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v; }
    wg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.waves = []; this.waveI = 0;
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(wg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      m.visible = false; m.renderOrder = 3; this.scene.add(m); this.waves.push({ m, t: 0, life: 1, R: 1, a: 1 });
    }
  }
  get fx() { return this.g.fx; }

  // a prop as a group of meshes (lod: the lighter copy); a grey box stands in for a file that did not load
  _model(name, lod, sx = 0.3, sy = 0.3, sz = 0.3) {
    const grp = new THREE.Group(), W = this.W[name], parts = W ? partsOf(lod ? W.tp : W.fp) : [];
    for (const p of parts) { const m = new THREE.Mesh(p.geometry, p.material); m.castShadow = true; m.userData.part = p.part; grp.add(m); }
    if (!parts.length) { const m = new THREE.Mesh(this.box, this.plain); m.scale.set(sx, sy, sz); grp.add(m); }
    return grp;
  }
  _rope() { const m = new THREE.Mesh(this.ropeGeo, this.ropeMat); m.frustumCulled = false; this.scene.add(m); return m; }
  _span(m, ax, ay, az, bx, by, bz) {
    const d = _a.set(bx - ax, by - ay, bz - az), l = d.length() || 0.001;
    m.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2); m.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / l)); m.scale.set(1, l, 1); m.visible = true;
  }

  // ------------------------------------------------------------------ turrets and drones
  _makeDev(e) {
    const root = new THREE.Group(), turret = e.kind === KIND.TURRET, d = { root, turret, seen: 0, yaw0: e.yaw, head: null, gun: null, t: Math.random() * 9, buzzT: Math.random() };
    if (turret) {
      const W = this.W.turret, base = new THREE.Group(), head = (d.head = new THREE.Group()), gun = (d.gun = new THREE.Group());
      for (const p of W ? partsOf(W.tp, ['base']) : []) { const m = new THREE.Mesh(p.geometry, p.material); m.castShadow = true; base.add(m); }
      for (const p of W ? partsOf(W.tp, ['head']) : []) { const m = new THREE.Mesh(p.geometry, p.material); m.castShadow = true; m.position.y = -0.6; gun.add(m); }
      if (!W) { const b = new THREE.Mesh(this.box, this.plain); b.scale.set(0.5, 0.4, 0.5); b.position.y = 0.2; base.add(b); const h = new THREE.Mesh(this.box, this.plain); h.scale.set(0.3, 0.25, 0.9); h.position.z = -0.2; gun.add(h); }
      gun.position.y = 0.6; head.add(gun);
      const lamp = new THREE.Mesh(this.lampGeo, this.lampMat[sides.ally(e.team) ? 0 : 1]); lamp.position.set(0, 0.25, 0.3); gun.add(lamp);
      root.add(base, head); root.rotation.y = e.yaw;
    } else {
      const body = this._model('drone', true, 0.5, 0.15, 0.5); root.add(body); root.rotation.order = 'YXZ';
      const lamp = new THREE.Mesh(this.lampGeo, this.lampMat[sides.ally(e.team) ? 0 : 1]); lamp.position.set(0, -0.06, -0.3); lamp.scale.setScalar(1.4); root.add(lamp);
    }
    this.scene.add(root); this.devs.set(e.id, d);
    return d;
  }
  /** draw the turret or drone that travels as soldier `e` */
  device(e, dt) {
    const d = this.devs.get(e.id) || this._makeDev(e), R = d.root;
    d.seen = this.frame; d.t += dt;
    R.visible = e.id !== this.hideDev;
    if (d.turret) {
      const b = this.building.get(e.id);
      let k = 1;
      if (b) { b.t += dt; k = clamp(b.t / b.dur, 0, 1); if (k >= 1) this.building.delete(e.id); else if (Math.random() < dt * 14) this.fx.glow.emit(e.x + rr(-0.3, 0.3), e.y + rr(0.1, 0.7), e.z + rr(-0.3, 0.3), rr(-1.5, 1.5), rr(0.5, 3), rr(-1.5, 1.5), rr(0.15, 0.3), 0.06, 0.02, 3.2, 2.2, 0.9, 1, 2, 9, 1, 0.001); }
      R.position.set(e.x, e.y, e.z); R.scale.set(1, 0.3 + 0.7 * k, 1);
      d.head.rotation.y = e.yaw - d.yaw0; d.gun.rotation.x = (e.pitch || 0) * k;
    } else {
      R.position.set(e.x, e.y + 1 + Math.sin(d.t * 7) * 0.015, e.z); R.rotation.set((e.pitch || 0) * 0.5, e.yaw, Math.sin(d.t * 5.3) * 0.05);
      d.buzzT -= dt;
      if (d.buzzT <= 0 && R.visible) { d.buzzT = 0.27; this.g.heroes.snd.buzz(e.x, e.y + 1, e.z); }
    }
  }
  /** where a turret's rounds leave it (world) */
  devMuzzle(id, out) {
    const d = this.devs.get(id);
    if (!d || !d.gun) return null;
    d.gun.updateWorldMatrix(true, false);
    return out.set(0.045, 0.02, -0.92).applyMatrix4(d.gun.matrixWorld);
  }
  built(id, secs) { this.building.set(id, { t: 0, dur: Math.max(0.2, secs) }); }
  /** a turret or a drone goes to pieces */
  wreck(x, y, z, big) {
    const F = this.fx;
    for (let i = 0; i < (big ? 14 : 9); i++) F.glow.emit(x, y, z, rr(-6, 6), rr(1, 7), rr(-6, 6), rr(0.25, 0.6), 0.09, 0.02, 3.3, 2.0, 0.7, 1, 2, 14, 0.8, 0.001);
    for (let i = 0; i < 4; i++) { const j = F.smoke.emit(x + rr(-0.3, 0.3), y + rr(0, 0.4), z + rr(-0.3, 0.3), rr(-0.8, 0.8), rr(0.8, 2.2), rr(-0.8, 0.8), rr(1.4, 2.4), 0.5, rr(1.6, 2.6), 0.16, 0.15, 0.14, 0.7, puff(), -0.3, 1.2, 0.05); F.smoke.wind[j] = 0.5; F.smoke.heat[j] = 0.5; F.smoke.cool[j] = 2; }
    F.glow.emit(x, y, z, 0, 0, 0, 0.14, 0.6, 2.4, 3.2, 2.2, 1.0, 0.9, 1, 0, 0, 0.001);
    F.flash(x, y + 0.3, z, 500, 0.16);
    this.g.heroes.snd.pop(x, y, z);
  }

  // ------------------------------------------------------------------ energy barriers
  barrierUp(b) {
    const col = new THREE.Color(TEAMS[b.team].color);
    const mat = new THREE.ShaderMaterial({
      vertexShader: BARRIER_VERT, fragmentShader: BARRIER_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uHit: { value: 0 }, uHp: { value: 1 }, uBorn: { value: 0 }, uColor: { value: col }, uSize: { value: new THREE.Vector2(b.w, b.h) }, uHitP: { value: new THREE.Vector2() } },
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.h), mat);
    m.position.set(b.x, b.y + b.h / 2, b.z); m.rotation.y = b.yaw; m.renderOrder = 3; this.scene.add(m);
    // the projector on the ground it stands on
    const foot = new THREE.Mesh(this.box, this.plain); foot.scale.set(b.w, 0.07, 0.16); foot.position.set(b.x, b.y + 0.035, b.z); foot.rotation.y = b.yaw; this.scene.add(foot);
    this.barriers.set(b.id, { b, m, foot, mat, age: 0 });
    this.g.heroes.snd.barrier(b.x, b.y + 1, b.z, true);
  }
  barrierHp(id, pct) { const B = this.barriers.get(id); if (B) B.mat.uniforms.uHp.value = clamp(pct / 100, 0, 1); }
  barrierHit(id, x, y, z, quiet) {
    const B = this.barriers.get(id);
    if (!B) return;
    const b = B.b, u = (x - b.x) * Math.cos(b.yaw) - (z - b.z) * Math.sin(b.yaw), U = B.mat.uniforms;
    U.uHitP.value.set(u + b.w / 2, y - b.y); U.uHit.value = 1;
    const c = GLOW[b.team];
    this.fx.glow.emit(x, y, z, 0, 0, 0, 0.14, 0.2, 0.9, c[0], c[1], c[2], 0.8, 3, 0, 0, 0.001);
    if (!quiet) this.g.heroes.snd.barrierHit(x, y, z);
  }
  barrierDown(id) {
    const B = this.barriers.get(id);
    if (!B) return;
    const b = B.b, c = GLOW[b.team], F = this.fx;
    for (let i = 0; i < 14; i++) { const u = rr(-b.w / 2, b.w / 2); F.glow.emit(b.x + u * Math.cos(b.yaw), b.y + rr(0.1, b.h), b.z - u * Math.sin(b.yaw), rr(-2, 2), rr(-1, 3), rr(-2, 2), rr(0.25, 0.55), 0.1, 0.02, c[0], c[1], c[2], 1, 2, 6, 1, 0.001); }
    this.g.heroes.snd.barrier(b.x, b.y + 1, b.z, false);
    this.scene.remove(B.m, B.foot); B.m.geometry.dispose(); B.mat.dispose(); this.barriers.delete(id);
  }

  // ------------------------------------------------------------------ the Falcon's beacon
  beacon(k) {
    const own = k.team === this.g.net.team, c = sides.glow(k.team), col = new THREE.Color(sides.color(k.team));      // a beacon says whose it is: green or red
    const m = new THREE.Mesh(this.beaconGeo, new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(2.2), fog: false })); m.position.set(k.x, k.y + 0.3, k.z); this.scene.add(m);
    let ring = null;
    if (own) {          // the reach of it, for those it works for
      ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.5, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      ring.scale.setScalar(k.r); ring.position.set(k.x, this.g.world.surfaceAt(k.x, k.z) + 0.12, k.z); ring.renderOrder = 2; this.scene.add(ring);
    }
    this.beacons.push({ k, m, ring, t: 0, ping: 0 });
    this.fx.glow.emit(k.x, k.y + 0.3, k.z, 0, 0, 0, 0.5, 0.5, own ? k.r * 2 : 5, c[0], c[1], c[2], 0.6, 3, 0, 0, 0.001);
    this.g.heroes.snd.beacon(k.x, k.y, k.z);
  }

  // ------------------------------------------------------------------ rockets (the Vulcan's) and the missiles of his salvo
  /** onHit(x, y, z, tankId): for the shooter's own rocket — he reports where it went off. Others' rockets only fly. */
  rocket(ox, oy, oz, dx, dy, dz, speed, team, onHit) {
    const m = this._model('rocket', true, 0.06, 0.06, 0.6); m.position.set(ox, oy, oz); m.quaternion.setFromUnitVectors(FWD, _a.set(dx, dy, dz)); this.scene.add(m);
    this.rockets.push({ m, x: ox, y: oy, z: oz, dx, dy, dz, speed, team, onHit, t: 0 });
    this.fx.flash(ox, oy, oz, 420, 0.1); this.fx.muzzle(ox, oy, oz, -dx, -dy, -dz);
  }
  /** list: the server's — [0 soldier | 1 tank, id, 0, 0, delay, flight] or [2, x, y, z, delay, flight]; from: who fires (a soldier entity or the player) */
  barrage(owner, list) {
    for (const k of list) this.missiles.push({ m: null, owner, kind: k[0], id: k[1], tx: k[1], ty: k[2], tz: k[3], delay: k[4], flight: k[5], t: 0, p0: null, p1: null, last: new THREE.Vector3() });
  }
  _trail(x, y, z, big) {
    const F = this.fx, j = F.smoke.emit(x, y, z, rr(-0.3, 0.3), rr(-0.1, 0.5), rr(-0.3, 0.3), rr(0.9, 1.5), big ? 0.3 : 0.2, big ? 1.5 : 1.0, 0.72, 0.71, 0.7, 0.45, puff(), -0.1, 1.5, 0.03);
    F.smoke.wind[j] = 0.5; F.smoke.heat[j] = 0.4; F.smoke.cool[j] = 4;
    F.glow.emit(x, y, z, 0, 0, 0, 0.07, big ? 0.7 : 0.45, 0.15, 3.3, 2.1, 0.8, 1, 0, 0, 0, 0.001);
  }

  // ------------------------------------------------------------------ ropes, blinks, marks
  ownRope(ax, ay, az, bx, by, bz) { if (ax === null) this.own.visible = false; else this._span(this.own, ax, ay, az, bx, by, bz); }
  rope(id, x, y, z) { let r = this.ropes.get(id); if (!r) { r = { m: this._rope(), x, y, z, t: 0 }; this.ropes.set(id, r); } r.x = x; r.y = y; r.z = z; r.t = 0; }
  blink(x0, y0, z0, x1, y1, z1, team) {
    const F = this.fx, c = team ? [2.6, 0.7, 1.4] : [1.2, 1.0, 3.2], n = 9;
    for (let i = 0; i <= n; i++) { const k = i / n; F.glow.emit(x0 + (x1 - x0) * k, y0 + 1 + (y1 - y0) * k, z0 + (z1 - z0) * k, 0, 0, 0, 0.22 + k * 0.2, 0.7, 0.1, c[0], c[1], c[2], 0.55, 0, 0, 0, 0.001); }
    F.glow.emit(x0, y0 + 1, z0, 0, 0, 0, 0.2, 0.4, 2.2, c[0], c[1], c[2], 0.7, 3, 0, 0, 0.001); F.glow.emit(x1, y1 + 1, z1, 0, 0, 0, 0.2, 2.2, 0.3, c[0], c[1], c[2], 0.7, 3, 0, 0, 0.001);
  }
  mark(owner, target, x, y, z, secs, team) {
    this.unmark(owner);
    const m = this._model('blade', true, 0.03, 0.03, 0.3); m.scale.setScalar(1.7); m.rotation.x = -Math.PI / 2; this.scene.add(m);      // tip down
    this.marks.set(owner, { m, target, x, y, z, t: secs, team, ping: 0 });
  }
  unmark(owner) { const k = this.marks.get(owner); if (k) { this.scene.remove(k.m); this.marks.delete(owner); } }

  // ------------------------------------------------------------------ one-off bursts
  /** the piercing round: a line of light from the muzzle */
  beam(ax, ay, az, bx, by, bz) {
    const F = this.fx, dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz) || 1, n = Math.min(44, Math.ceil(l / 2.2));
    F.tracer(ax, ay, az, bx, by, bz, null);
    for (let i = 1; i <= n; i++) { const k = (i / n) * Math.min(1, 97 / l); F.glow.emit(ax + dx * k, ay + dy * k, az + dz * k, 0, 0, 0, 0.3 + i * 0.006, 0.16, 0.03, 1.2, 2.4, 3.4, 0.9, 0, 0, 0, 0.001); }
  }
  /** a ring that runs out over the ground to R metres */
  wave(x, y, z, R, c, life = 0.5, a = 1) {
    const w = this.waves[this.waveI++ % this.waves.length], m = w.m;
    w.t = 0; w.life = life; w.R = R; w.a = a;
    m.material.color.setRGB(c[0], c[1], c[2]); m.material.opacity = a; m.position.set(x, y + 0.12, z); m.scale.setScalar(0.4); m.visible = true;
  }
  ring(x, y, z, R, c, a = 0.6, life = 0.5) { this.fx.glow.emit(x, y, z, 0, 0, 0, life, 1, R * 2, c[0], c[1], c[2], a, 3, 0, 0, 0.001); }
  roar(x, y, z, R, team) { this.wave(x, y, z, R, [2.4, 0.9, 0.35], 0.6, 0.9); this.ring(x, y + 1.3, z, R * 0.4, [2.8, 1.4, 0.6], 0.45, 0.35); this.fx.dustRing(x, y, z, Math.min(5, R * 0.4), false); }
  quake(x, y, z, R, big) {
    const F = this.fx;
    F.dustRing(x, y, z, R * 0.75, true);
    this.wave(x, y, z, R, big ? [3.0, 1.3, 0.45] : [2.2, 1.5, 0.9], big ? 0.5 : 0.4, big ? 1 : 0.7);
    for (let i = 0; i < 9; i++) { const a = Math.random() * 6.28, sp = rr(2, 7); F.smoke.emit(x, y + 0.2, z, Math.cos(a) * sp, rr(5, 11), Math.sin(a) * sp, rr(0.8, 1.4), 0.22, 0.1, 0.24, 0.19, 0.13, 1, 1, 17, 0.2, 0.001); }
    F.decal(F.scorch, x, y + 0.03, z, 0, 1, 0, R * (big ? 0.9 : 0.7));
    this.g.heroes.snd.quake(x, y, z, big);
  }
  transform(x, y, z, on) {
    const F = this.fx;
    for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.28, j = F.smoke.emit(x + Math.cos(a) * 0.4, y + rr(0.3, 1.8), z + Math.sin(a) * 0.4, Math.cos(a) * rr(1, 3), rr(0.6, 2.6), Math.sin(a) * rr(1, 3), rr(0.9, 1.5), 0.8, rr(2.0, 3.0), 0.3, 0.1, 0.07, 0.75, puff(), -0.2, 2, 0.03); F.smoke.heat[j] = on ? 1.2 : 0.3; F.smoke.cool[j] = 2.5; }
    F.glow.emit(x, y + 1.2, z, 0, 0, 0, 0.3, on ? 0.6 : 3.2, on ? 3.6 : 0.4, 3.2, 1.0, 0.3, 0.8, 0, 0, 0, 0.001);
    F.flash(x, y + 1.2, z, 700, 0.25, 0xff5a30);
    this.g.heroes.snd.transform(x, y, z, on);
  }
  claws(x, y, z, yaw, heavy) {
    const F = this.fx, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    for (let i = -1; i <= 1; i++) F.glow.emit(x + fx * 1.6 + rx * i * 0.35, y + 1.5 + i * 0.12, z + fz * 1.6 + rz * i * 0.35, rx * (heavy ? 0 : 9), heavy ? -9 : -2, rz * (heavy ? 0 : 9), 0.16, 0.5, 0.2, 3.2, 1.3, 0.6, 0.9, 2, 0, 2, 0.001);
  }
  shimmer(x, y, z, on) { const F = this.fx; for (let i = 0; i < 8; i++) F.glow.emit(x + rr(-0.4, 0.4), y + rr(0.2, 1.8), z + rr(-0.4, 0.4), 0, rr(0.2, 1.2), 0, rr(0.25, 0.5), on ? 0.35 : 0.1, on ? 0.05 : 0.4, 1.0, 1.6, 2.6, 0.5, 0, 0, 0, 0.02); }
  empBurst(x, y, z, R) {
    const F = this.fx, c = [0.6, 1.5, 3.4];
    this.wave(x, y, z, R, [0.5, 1.4, 3.2], 0.65, 1); this.wave(x, y, z, R * 0.6, [1.2, 2.0, 3.2], 0.4, 0.8);
    this.ring(x, y + 0.6, z, R * 0.35, [1.6, 2.4, 3.4], 0.7, 0.3);
    F.glow.emit(x, y + 0.6, z, 0, 0, 0, 0.2, 1, R * 0.9, 1.6, 2.4, 3.6, 0.85, 0, 0, 0, 0.001);
    for (let i = 0; i < 22; i++) { const a = Math.random() * 6.28, sp = rr(4, 14); F.glow.emit(x, y + 0.4, z, Math.cos(a) * sp, rr(0, 6), Math.sin(a) * sp, rr(0.2, 0.5), 0.12, 0.02, c[0], c[1], c[2], 1, 2, 5, 1.5, 0.001); }
    F.flash(x, y + 1, z, 1500, 0.22, 0x66bbff);
    this.g.heroes.snd.emp(x, y, z);
  }
  /** an enemy scope catching the light */
  glint(x, y, z) { this.fx.glow.emit(x, y, z, 0, 0, 0, 0.12, 0.55, 0.7, 3.2, 3.2, 3.5, 0.85, 1, 0, 0, 0.02); }

  // ------------------------------------------------------------------ every frame
  update(dt, cam) {
    const g = this.g, net = g.net, F = this.fx, W = g.world;
    this.frame++; this.time += dt; this.accT += dt;
    const tick = this.accT > 0.05;                // trails and pings at 20 Hz whatever the frame rate
    if (tick) this.accT = 0;
    for (const w of this.waves) {
      if (!w.m.visible) continue;
      w.t += dt;
      const k = w.t / w.life;
      if (k >= 1) { w.m.visible = false; continue; }
      w.m.scale.setScalar(Math.max(0.4, w.R * (1 - (1 - k) * (1 - k)))); w.m.material.opacity = w.a * (1 - k * k);
    }
    for (const [id, d] of this.devs) if (d.seen < this.frame - 1) { this.scene.remove(d.root); this.devs.delete(id); this.building.delete(id); }
    for (const B of this.barriers.values()) { const U = B.mat.uniforms; B.age += dt; U.uTime.value = this.time; U.uBorn.value = Math.min(1, B.age / 0.35); U.uHit.value = Math.max(0, U.uHit.value - dt * 2.6); }
    for (let i = this.beacons.length - 1; i >= 0; i--) {
      const k = this.beacons[i]; k.t += dt; k.ping -= dt;
      k.m.rotation.y += dt * 2.2; k.m.position.y = k.k.y + 0.3 + Math.sin(k.t * 3) * 0.04;
      if (k.ring) k.ring.material.opacity = 0.32 + 0.16 * Math.sin(k.t * 4);
      if (k.ping <= 0) { k.ping = 1.3; const c = sides.glow(k.k.team); F.glow.emit(k.k.x, k.k.y + 0.3, k.k.z, 0, 0, 0, 0.7, 0.3, 4.5, c[0], c[1], c[2], 0.45, 3, 0, 0, 0.001); }
      if (k.t >= k.k.time) { this.scene.remove(k.m); k.m.material.dispose(); if (k.ring) { this.scene.remove(k.ring); k.ring.material.dispose(); } this.beacons.splice(i, 1); }
    }
    // rockets fly straight; the shooter's own are checked against the world, tanks and soldiers
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i], step = r.speed * dt;
      r.t += dt;
      let hit = null, th = -1;
      const h = W.raycast(r.x, r.y, r.z, r.dx, r.dy, r.dz, step + 0.3);
      let t = h ? h.t : step + 1;
      if (h) hit = true;
      if (r.onHit) {
        for (const tk of net.tanks.values()) { if (!tk.alive || tk.team === r.team) continue; const tt = rayTank(r.x, r.y, r.z, r.dx, r.dy, r.dz, g.tankState(tk)); if (tt >= 0 && tt < Math.min(t, step + 0.3)) { t = tt; th = tk.id; hit = true; } }
        for (const e of net.soldiers.values()) { if (e.id === net.id || e.team === r.team || !(e.flags & FLAG.ALIVE) || e.flags & FLAG.INTANK) continue; const k = soldierHit(e, r.x, r.y, r.z, r.dx, r.dy, r.dz); if (k && k.t < Math.min(t, step + 0.3)) { t = k.t; th = -1; hit = true; } }
      }
      if (hit || r.t > 8) {
        const k = hit ? Math.max(0, t - 0.15) : 0;
        if (r.onHit) r.onHit(r.x + r.dx * k, r.y + r.dy * k, r.z + r.dz * k, th);
        this.scene.remove(r.m); this.rockets.splice(i, 1);
        continue;
      }
      r.x += r.dx * step; r.y += r.dy * step; r.z += r.dz * step; r.m.position.set(r.x, r.y, r.z);
      if (tick) this._trail(r.x - r.dx * 0.5, r.y - r.dy * 0.5, r.z - r.dz * 0.5, true);
    }
    // missiles climb out of the launcher and come down on whatever they were given
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.t += dt;
      if (m.t < m.delay) continue;
      if (!m.m) {
        const o = m.owner, yaw = o.yaw || 0;
        m.p0 = new THREE.Vector3(o.x + Math.cos(yaw) * 0.3, o.y + 1.9, o.z - Math.sin(yaw) * 0.3); m.last.copy(m.p0);
        m.m = this._model('rocket', true, 0.05, 0.05, 0.45); m.m.scale.setScalar(0.75); this.scene.add(m.m);
        this.g.heroes.snd.missile(m.p0.x, m.p0.y, m.p0.z); F.flash(m.p0.x, m.p0.y, m.p0.z, 260, 0.08);
      }
      let tx = m.tx, ty = m.ty, tz = m.tz;
      if (m.kind === 0) { const e = net.soldiers.get(m.id); if (e) { m.tx = tx = e.x; m.ty = ty = e.y + 0.9; m.tz = tz = e.z; m.kind0 = true; } else if (!m.kind0) { tx = m.p0.x; ty = m.p0.y; tz = m.p0.z; } }
      else if (m.kind === 1) { const e = net.tanks.get(m.id); if (e) { m.tx = tx = e.x; m.ty = ty = e.y + 1.4; m.tz = tz = e.z; } }
      const k = Math.min(1, (m.t - m.delay) / m.flight), a = 1 - k, hgt = 9 + Math.min(14, Math.hypot(tx - m.p0.x, tz - m.p0.z) * 0.22);
      const cx = m.p0.x + (tx - m.p0.x) * 0.3, cy = Math.max(m.p0.y, ty) + hgt, cz = m.p0.z + (tz - m.p0.z) * 0.3;
      const x = a * a * m.p0.x + 2 * a * k * cx + k * k * tx, y = a * a * m.p0.y + 2 * a * k * cy + k * k * ty, z = a * a * m.p0.z + 2 * a * k * cz + k * k * tz;
      _b.set(x - m.last.x, y - m.last.y, z - m.last.z);
      if (_b.lengthSq() > 1e-6) m.m.quaternion.setFromUnitVectors(FWD, _b.normalize());
      m.m.position.set(x, y, z); m.last.set(x, y, z);
      if (tick) this._trail(x, y, z, false);
      if (k >= 1) { this.scene.remove(m.m); this.missiles.splice(i, 1); }
    }
    // other players' grapple ropes: from the chest to the hook until they get there
    for (const [id, r] of this.ropes) {
      const e = net.soldiers.get(id);
      r.t += dt;
      if (!e || !(e.flags & FLAG.ALIVE) || r.t > 3.2 || Math.hypot(e.x - r.x, e.y + 1 - r.y, e.z - r.z) < 2.4) { this.scene.remove(r.m); this.ropes.delete(id); continue; }
      this._span(r.m, e.x, e.y + 1.3, e.z, r.x, r.y, r.z);
    }
    for (const [owner, k] of this.marks) {
      k.t -= dt; k.ping -= dt;
      const e = k.target ? net.soldiers.get(k.target) : null, live = e && e.flags & FLAG.ALIVE;
      if (live) { k.x = e.x; k.y = e.y; k.z = e.z; }
      const hy = k.y + (live ? (e.flags & FLAG.CROUCH ? 1.75 : 2.3) : 0.75) + Math.sin(this.time * 4) * 0.05;
      k.m.position.set(k.x, hy, k.z); k.m.rotation.z += dt * 2.4;
      if (k.ping <= 0) { k.ping = 0.5; const c = k.team ? [2.8, 0.6, 1.2] : [1.2, 0.9, 3.2]; F.glow.emit(k.x, hy - 0.1, k.z, 0, 0, 0, 0.45, 0.25, 0.9, c[0], c[1], c[2], 0.6, 3, 0, 0, 0.001); }
      if (k.t <= 0) this.unmark(owner);
    }
    // tanks an EMP has shut down spit sparks until they come back
    for (const [id, until] of this.empTanks) {
      const tk = net.tanks.get(id);
      if (!tk || !tk.alive || net.serverTime > until) { this.empTanks.delete(id); continue; }
      if (tick && Math.random() < 0.5) { const s = g.tankState(tk); F.glow.emit(s.x + rr(-1.6, 1.6), s.y + rr(0.8, 2.4), s.z + rr(-1.6, 1.6), rr(-2, 2), rr(0, 3), rr(-2, 2), rr(0.12, 0.3), 0.14, 0.02, 0.7, 1.6, 3.4, 1, 2, 6, 1, 0.001); if (Math.random() < 0.12) this.g.heroes.snd.zap(s.x, s.y + 1.5, s.z); }
    }
  }

  /** leave the battle: everything goes */
  reset() {
    for (const d of this.devs.values()) this.scene.remove(d.root); this.devs.clear(); this.building.clear();
    for (const id of [...this.barriers.keys()]) { const B = this.barriers.get(id); this.scene.remove(B.m, B.foot); B.m.geometry.dispose(); B.mat.dispose(); } this.barriers.clear();
    for (const k of this.beacons) { this.scene.remove(k.m); if (k.ring) this.scene.remove(k.ring); } this.beacons.length = 0;
    for (const r of this.rockets) this.scene.remove(r.m); this.rockets.length = 0;
    for (const m of this.missiles) if (m.m) this.scene.remove(m.m); this.missiles.length = 0;
    for (const r of this.ropes.values()) this.scene.remove(r.m); this.ropes.clear();
    for (const o of [...this.marks.keys()]) this.unmark(o);
    for (const w of this.waves) w.m.visible = false;
    this.empTanks.clear(); this.own.visible = false; this.hideDev = -1;
  }
}
