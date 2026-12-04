// T-HAMMER main battle tank: detailed procedural hull / turret / gun hierarchy, plus the manager that poses them.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { sides } from '../sides.js';
import { damp, wrapAngle } from '/shared/util.js';

const box = (sx, sy, sz, x, y, z) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
const rbox = (sx, sy, sz, x, y, z, r = 0.04) => new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(r, sx / 2.1, sy / 2.1, sz / 2.1)).translate(x, y, z);
const cylZ = (r0, r1, l, x, y, z, seg = 14) => new THREE.CylinderGeometry(r0, r1, l, seg).rotateX(Math.PI / 2).translate(x, y, z);
const cylX = (r, l, x, y, z, seg = 16) => new THREE.CylinderGeometry(r, r, l, seg).rotateZ(Math.PI / 2).translate(x, y, z);
const cylY = (r0, r1, h, x, y, z, seg = 14) => new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y + h / 2, z);
const strip = (g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; };
const merge = (list) => mergeGeometries(list.map(strip));
// side profile (x = toward the bow, y = up) extruded across the hull; the bow ends up pointing -Z
const side = (pts, width, bevel = 0.03, holes = null) => {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  if (holes) s.holes.push(new THREE.Path(holes.map(([x, y]) => new THREE.Vector2(x, y))));
  return new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 }).translate(0, 0, -width / 2).rotateY(Math.PI / 2);
};

let GEO = null;
export function tankGeometry() {
  if (GEO) return GEO;
  const hull = [], dark = [], gear = [], glass = [], wood = [];
  // lower hull between the tracks + the wide upper hull over them
  hull.push(side([[-3.4, 0.5], [-3.5, 1.12], [-3.32, 1.4], [1.25, 1.4], [3.22, 0.98], [3.5, 0.74], [3.02, 0.36], [-2.95, 0.36]], 2.26, 0.04));
  hull.push(side([[-3.36, 1.02], [-3.3, 1.42], [1.2, 1.42], [2.78, 1.08], [2.74, 1.0]], 3.5, 0.03));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) hull.push(box(0.045, 0.5, 0.98, s * 1.775, 0.77, -2.52 + i * 1.02));                    // armoured skirts
    hull.push(box(0.05, 0.05, 6.1, s * 1.78, 1.01, 0.03));
    hull.push(box(0.62, 0.04, 0.75, s * 1.44, 0.98, -3.14).rotateX(0), box(0.6, 0.035, 0.6, s * 1.44, 0.82, -3.52).rotateX(0));
    hull.push(box(0.62, 0.04, 0.5, s * 1.44, 1.0, 3.42), box(0.6, 0.3, 0.03, s * 1.44, 0.84, 3.66));                     // rear mud flap
    dark.push(box(0.6, 0.26, 0.02, s * 1.44, 0.56, 3.67));
    hull.push(rbox(0.52, 0.26, 1.25, s * 1.44, 1.56, 1.3, 0.03), rbox(0.5, 0.22, 0.8, s * 1.44, 1.54, -0.15, 0.03));    // stowage bins
    hull.push(cylZ(0.085, 0.085, 0.16, s * 1.15, 1.2, -2.93, 12)); glass.push(cylZ(0.07, 0.07, 0.02, s * 1.15, 1.2, -3.02, 12));
    for (const dx of [-0.11, 0.11]) hull.push(box(0.015, 0.2, 0.2, s * 1.15 + dx, 1.2, -3.0));
    hull.push(box(0.16, 0.1, 0.1, s * 1.0, 0.62, -3.52), box(0.16, 0.1, 0.1, s * 0.9, 0.7, 3.5));                        // tow lugs
    dark.push(new THREE.TorusGeometry(0.07, 0.018, 6, 12).rotateY(Math.PI / 2).translate(s * 1.0, 0.56, -3.56));
    // engine deck grilles
    dark.push(box(0.92, 0.02, 0.95, s * 0.6, 1.43, 2.35), box(0.92, 0.02, 0.6, s * 0.6, 1.43, 1.4));
    for (let i = 0; i < 9; i++) hull.push(box(0.94, 0.03, 0.035, s * 0.6, 1.455, 1.93 + i * 0.105));
    for (let i = 0; i < 5; i++) hull.push(box(0.035, 0.03, 0.6, s * 0.6 - 0.36 + i * 0.18, 1.455, 1.4));
    hull.push(box(0.3, 0.2, 0.5, s * 1.3, 1.18, 3.3)); dark.push(box(0.22, 0.12, 0.03, s * 1.3, 1.18, 3.56));            // exhausts
    gear.push(cylX(0.27, 0.95, s * 0.56, 1.3, 3.72, 14)); dark.push(cylX(0.278, 0.05, s * 0.56 - 0.25, 1.3, 3.72, 14), cylX(0.278, 0.05, s * 0.56 + 0.25, 1.3, 3.72, 14));
  }
  wood.push(cylX(0.13, 2.7, 0, 0.92, 3.68, 10));                                                                          // unditching log
  hull.push(box(0.06, 0.2, 0.06, -1.0, 0.9, 3.62), box(0.06, 0.2, 0.06, 1.0, 0.9, 3.62));
  // glacis: reactive armour tiles, driver's hatch and periscopes, spare track links
  const gl = Math.atan2(0.42, 1.97);
  for (let r = 0; r < 2; r++) for (let i = 0; i < 6; i++) hull.push(box(0.44, 0.07, 0.34, -1.25 + i * 0.5, 0, r * 0.4 - 0.2).rotateX(gl).translate(0, 1.27 - r * 0.085, -2.1 - r * 0.0));
  hull.push(rbox(0.74, 0.07, 0.56, 0, 1.44, -0.95, 0.03)); for (const dx of [-0.24, 0, 0.24]) { hull.push(box(0.17, 0.09, 0.1, dx, 1.48, -1.3)); glass.push(box(0.14, 0.055, 0.02, dx, 1.485, -1.355)); }
  for (let i = 0; i < 4; i++) dark.push(box(0.5, 0.05, 0.15, 0, 0, -0.3 + i * 0.17).rotateX(0.62).translate(0, 0.62, -3.3));

  // running gear: track loop with a real gap, road wheels, sprocket, idler, return rollers
  const loop = side([[-2.7, 0], [2.75, 0], [3.42, 0.42], [3.5, 0.66], [3.36, 0.92], [3.2, 0.98], [-3.15, 0.98], [-3.4, 0.9], [-3.52, 0.62], [-3.4, 0.38]], 0.56, 0,
    [[-2.66, 0.085], [-3.31, 0.44], [-3.42, 0.62], [-3.33, 0.83], [-3.12, 0.895], [3.17, 0.895], [3.29, 0.86], [3.4, 0.66], [3.33, 0.47], [2.7, 0.085]]);
  const tracks = merge([loop.clone().translate(-1.44, 0, 0), loop.clone().translate(1.44, 0, 0)]);
  const tires = [], discs = [];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const z = -2.42 + i * 0.955;
      for (const o of [-0.15, 0.15]) { tires.push(cylX(0.37, 0.2, s * (1.44 + o), 0.455, z, 18)); discs.push(cylX(0.27, 0.215, s * (1.44 + o), 0.455, z, 14)); }
      discs.push(cylX(0.1, 0.56, s * 1.44, 0.455, z, 10));
      for (let b = 0; b < 6; b++) discs.push(box(0.03, 0.035, 0.035, s * 1.705, 0.455 + Math.sin(b * 1.047) * 0.18, z + Math.cos(b * 1.047) * 0.18));
    }
    discs.push(cylX(0.3, 0.3, s * 1.44, 0.63, 3.1, 14), cylX(0.29, 0.5, s * 1.44, 0.61, -3.12, 14), cylX(0.13, 0.58, s * 1.44, 0.63, 3.1, 8));
    for (let b = 0; b < 11; b++) discs.push(box(0.5, 0.07, 0.07, 0, 0, 0).rotateX(b * 0.571).translate(s * 1.44, 0.63 + Math.sin(b * 0.571) * 0.33, 3.1 + Math.cos(b * 0.571) * 0.33));
    for (const z of [-1.5, 0, 1.5]) discs.push(cylX(0.1, 0.5, s * 1.44, 0.8, z, 10));
  }
  for (const d of tires) dark.push(d);

  // turret (origin on the turret ring): welded shell, wedge cheeks, bustle rack, hatches, sights, launchers
  const turret = [], tGear = [], tDark = [], tGlass = [];
  const plan = new THREE.Shape([[-1.0, 1.55], [1.0, 1.55], [1.45, 0.5], [1.4, -1.2], [1.05, -1.78], [-1.05, -1.78], [-1.4, -1.2], [-1.45, 0.5]].map(([x, y]) => new THREE.Vector2(x, y)));
  turret.push(new THREE.ExtrudeGeometry(plan, { depth: 0.56, bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.08, bevelSegments: 2 }).rotateX(-Math.PI / 2).translate(0, 0.1, 0));
  turret.push(rbox(1.15, 0.6, 0.5, 0, 0.42, -1.74, 0.1), cylZ(0.24, 0.3, 0.4, 0, 0.42, -2.08, 14), box(2.05, 0.46, 0.75, 0, 0.42, 2.05));
  for (const s of [-1, 1]) {
    const a = Math.atan2(0.45, 1.05);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 3; i++) turret.push(box(0.06, 0.25, 0.36, 0, 0, -0.4 + i * 0.39).rotateY(-s * a).translate(s * 1.3, 0.24 + r * 0.28, -0.98));
    turret.push(rbox(0.3, 0.36, 1.05, s * 1.56, 0.44, 0.85, 0.04));
    for (let i = 0; i < 4; i++) { tDark.push(new THREE.CylinderGeometry(0.052, 0.052, 0.26, 8).rotateX(-0.95).rotateY(-s * 0.5).translate(s * 1.5, 0.62 + (i >> 1) * 0.13, -0.25 - (i & 1) * 0.15)); }
    turret.push(box(0.12, 0.3, 0.42, s * 1.47, 0.62, -0.33));
    turret.push(cylY(0.03, 0.03, 0.08, s * 1.0, 0.72, 1.55, 6)); tDark.push(cylY(0.008, 0.016, 2.6, s * 1.0, 0.8, 1.55, 5));
    // bustle rack
    for (const y of [0.22, 0.44, 0.66]) tDark.push(cylZ(0.02, 0.02, 0.62, s * 1.04, y, 2.72, 5));
    for (const z of [2.42, 2.72, 3.02]) tDark.push(cylY(0.02, 0.02, 0.48, s * 1.04, 0.2, z, 5));
  }
  for (const y of [0.22, 0.44, 0.66]) tDark.push(cylX(0.02, 2.08, 0, y, 3.03, 5));
  for (const x of [-0.5, 0, 0.5]) tDark.push(cylY(0.02, 0.02, 0.48, x, 0.2, 3.03, 5));
  tDark.push(box(2.06, 0.02, 0.6, 0, 0.2, 2.72));
  tGear.push(rbox(0.8, 0.34, 0.42, -0.5, 0.4, 2.72, 0.08), rbox(0.55, 0.3, 0.4, 0.35, 0.38, 2.74, 0.1), cylX(0.13, 1.7, 0, 0.72, 2.6, 10), rbox(0.3, 0.38, 0.36, 0.82, 0.42, 2.72, 0.06));
  // commander's cupola + machine gun, loader's hatch, sights
  turret.push(cylY(0.37, 0.4, 0.2, 0.5, 0.72, 0.3, 16), cylY(0.3, 0.3, 0.05, 0.5, 0.92, 0.3, 16), cylY(0.33, 0.33, 0.04, -0.52, 0.72, 0.35, 16), box(0.1, 0.05, 0.16, -0.52, 0.76, 0.66));
  for (let i = 0; i < 8; i++) { const a = i * 0.785; tGlass.push(box(0.13, 0.07, 0.03, 0, 0, 0).rotateY(-a).translate(0.5 + Math.sin(a) * 0.385, 0.86, 0.3 - Math.cos(a) * 0.385)); }
  turret.push(box(0.34, 0.26, 0.42, 0.55, 0.85, -0.78), cylY(0.14, 0.14, 0.34, -0.25, 0.72, 0.95, 12), box(0.2, 0.16, 0.2, -0.25, 1.1, 0.95));
  tGlass.push(box(0.26, 0.15, 0.02, 0.55, 0.88, -0.995), box(0.14, 0.1, 0.02, -0.25, 1.1, 0.845));
  tDark.push(cylY(0.03, 0.03, 0.3, 0.5, 0.94, -0.05, 6), rbox(0.09, 0.11, 0.62, 0.5, 1.28, -0.2, 0.02), cylZ(0.022, 0.022, 0.75, 0.5, 1.28, -0.85, 6), cylZ(0.032, 0.032, 0.1, 0.5, 1.28, -1.24, 6), box(0.16, 0.16, 0.24, 0.66, 1.2, -0.1));
  turret.push(cylY(0.02, 0.02, 0.5, -0.9, 0.72, 0.9, 5), box(0.07, 0.07, 0.07, -0.9, 1.24, 0.9));                           // wind sensor
  tDark.push(cylZ(0.03, 0.03, 0.5, 0.36, 0.42, -2.2, 6));                                                                   // coax
  // main gun (origin on the trunnion, bore along -Z)
  const gun = [cylZ(0.13, 0.135, 1.25, 0, 0, -0.62), cylZ(0.105, 0.11, 1.2, 0, 0, -1.8), cylZ(0.16, 0.16, 0.72, 0, 0, -2.55, 16), cylZ(0.168, 0.168, 0.05, 0, 0, -2.2, 16), cylZ(0.168, 0.168, 0.05, 0, 0, -2.9, 16),
    cylZ(0.092, 0.098, 1.9, 0, 0, -3.82), cylZ(0.112, 0.112, 0.2, 0, 0, -4.8, 16), box(0.06, 0.05, 0.12, 0, 0.11, -4.76)];
  const gunDark = [cylZ(0.075, 0.075, 0.02, 0, 0, -4.905, 12)];
  const mark = [];
  for (const s of [-1, 1]) mark.push(box(0.02, 0.16, 0.8, s * 1.725, 0.44, 0.95), box(0.02, 0.05, 0.8, s * 1.725, 0.3, 0.95));
  GEO = { hull: merge(hull), dark: merge(dark), gear: merge(gear), wood: merge(wood), glass: merge(glass), tracks, discs: merge(discs), turret: merge(turret), tGear: merge(tGear), tDark: merge(tDark), tGlass: merge(tGlass), gun: merge(gun), gunDark: merge(gunDark), mark: merge(mark) };
  return GEO;
}

export class TankVisual {
  constructor(team, T) {
    const G = tankGeometry();
    const camoT = team ? T.camo1 : T.camo0;
    this.team = team;
    this.camo = new THREE.MeshStandardMaterial({ map: camoT.map, normalMap: camoT.normalMap, roughness: 0.72, metalness: 0.2 });
    this.camo.map.repeat.set(0.3, 0.3); this.camo.normalMap.repeat.set(0.3, 0.3);
    this.trackTex = T.track.map.clone(); this.trackTex.needsUpdate = true; this.trackTex.repeat.set(1.4, 1);
    this.trackM = new THREE.MeshStandardMaterial({ map: this.trackTex, roughness: 0.85, metalness: 0.45, color: 0x8e8a84 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.75, metalness: 0.35 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0a1a22, roughness: 0.08, metalness: 0.85, emissive: 0x102a38 });
    this.gearM = new THREE.MeshStandardMaterial({ map: T.fabric.map, normalMap: T.fabric.normalMap, color: team ? 0x7a6a50 : 0x5d6650, roughness: 1 });
    const wood = new THREE.MeshStandardMaterial({ map: T.bark.map, color: 0x8a7a66, roughness: 1 });
    this.markM = new THREE.MeshBasicMaterial({ color: sides.color(team) });      // the stripe on the turret: green on the player's own tanks, red on the others
    const g = (this.group = new THREE.Group());
    const add = (parent, geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m; };
    add(g, G.hull, this.camo); add(g, G.tracks, this.trackM); add(g, G.discs, this.camo); add(g, G.dark, dark); add(g, G.gear, this.gearM, false); add(g, G.wood, wood, false); add(g, G.glass, glass, false);
    this.turret = new THREE.Group(); this.turret.position.set(0, 1.42, -0.25); g.add(this.turret);
    add(this.turret, G.turret, this.camo); add(this.turret, G.tGear, this.gearM, false); add(this.turret, G.tDark, dark, false); add(this.turret, G.tGlass, glass, false); add(this.turret, G.mark, this.markM, false);
    this.gun = new THREE.Group(); this.gun.position.set(0, 0.42, -1.55); this.turret.add(this.gun);
    add(this.gun, G.gun, this.camo); add(this.gun, G.gunDark, dark, false);
    g.rotation.order = 'YXZ';
    this.alive = true; this.pitch = 0; this.roll = 0; this.recoil = 0; this.smokeT = 0; this.px = null; this.pz = 0; this.speed = 0;
    this.tmp = new THREE.Vector3();
  }

  setAlive(alive) {
    if (alive === this.alive) return;
    this.alive = alive;
    this.camo.color.setScalar(alive ? 1 : 0.13); this.trackM.color.set(alive ? 0x8e8a84 : 0x222222); this.markM.color.set(alive ? sides.color(this.team) : '#222'); this.gearM.color.set(alive ? (this.team ? 0x7a6a50 : 0x5d6650) : 0x151515);
    this.turret.rotation.z = alive ? 0 : 0.06; this.turret.position.y = alive ? 1.42 : 1.37;
  }

  // pose from terrain: yaw + pitch/roll sampled under the hull
  place(x, y, z, yaw, turretYaw, gunPitch, world, dt) {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const hf = world.surfaceAt(x - s * 3, z - c * 3), hb = world.surfaceAt(x + s * 3, z + c * 3);
    const hr = world.surfaceAt(x + c * 1.4, z - s * 1.4), hl = world.surfaceAt(x - c * 1.4, z + s * 1.4);
    this.pitch = damp(this.pitch, Math.atan2(hf - hb, 6), 8, dt); this.roll = damp(this.roll, Math.atan2(hr - hl, 2.8), 8, dt);
    const g = this.group;
    g.position.set(x, Math.max(y, (hf + hb + hr + hl) / 4 - 0.05), z);
    g.rotation.set(this.pitch, yaw, this.roll);
    this.turret.rotation.y = wrapAngle(turretYaw - yaw);
    this.recoil = damp(this.recoil, 0, 7, dt);
    this.gun.rotation.x = gunPitch; this.gun.position.z = -1.55 + this.recoil * 0.45;
    if (this.px !== null && dt > 0) { const v = Math.hypot(x - this.px, z - this.pz) / dt; this.speed = damp(this.speed, Math.min(v, 14), 6, dt); const fwd = (x - this.px) * -s + (z - this.pz) * -c; this.trackTex.offset.x -= fwd * 0.35; }
    this.px = x; this.pz = z;
  }
  muzzle(out) { return this.gun.localToWorld(out.set(0, 0, -4.95)); }
  gunDir(out) { return out.set(0, 0, -1).transformDirection(this.gun.matrixWorld); }
}

export class TankManager {
  constructor(scene, T, world, fx) { this.scene = scene; this.T = T; this.world = world; this.fx = fx; this.tanks = new Map(); }
  ensure(id, team) {
    let t = this.tanks.get(id);
    if (!t) { t = new TankVisual(team, this.T); t.id = id; this.scene.add(t.group); this.tanks.set(id, t); }
    return t;
  }
  // states: iterable of { id, team, x,y,z, yaw, turretYaw, gunPitch, alive }
  update(states, dt, time) {
    for (const s of states) {
      const t = this.ensure(s.id, s.team);
      t.setAlive(s.alive);
      t.place(s.x, s.y, s.z, s.yaw, s.turretYaw, s.gunPitch, this.world, dt);
      t.state = s;
      t.smokeT -= dt;
      if (!s.alive && t.smokeT <= 0) { t.smokeT = 0.09; this.fx.wreckSmoke(s.x, s.y + 1.9, s.z); }
      else if (s.alive && t.speed > 1.5 && t.smokeT <= 0) { t.smokeT = 0.07; this.fx.trackDust(t.group, t.speed); }
    }
  }
  remove(id) { const t = this.tanks.get(id); if (t) { this.scene.remove(t.group); this.tanks.delete(id); } }
  clear() { for (const id of [...this.tanks.keys()]) this.remove(id); }
}
