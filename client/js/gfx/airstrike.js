// Air raid, the part drawn in the world: red warning walls along both edges of the lane, the bomber formation, the bombs
// on their way down. The explosions are the ordinary ones (server 'x' events → Fx.explosion). Timing comes from the room
// clock, so every client sees the same bomb over the same roof at the same moment.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD } from '/shared/world.js';
import { AIRSTRIKE as A, BOMB_GRAVITY } from '/shared/airstrike.js';

const WALL_H = 12, WALL_STEP = 4;
const LEAD_IN = 650, LEAD_OUT = 800;                     // the bombers are drawn from this far before the lane to this far past it (m)
const FORMATION = [[0, 0], [-13, -7], [13, -7]];         // per bomber: metres off the centre line, metres ahead of the leader
const SHELF = 1.2;                                       // level of the village (world.js YV)

const WALL_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const WALL_FRAG = /* glsl */`
uniform float uTime, uUrgent, uFade, uGain;
varying vec2 vUv;
void main(){
  float h = vUv.y;
  float dash = smoothstep(0.27, 0.33, abs(fract(vUv.x * 0.2 - uTime * 0.5) - 0.5));        // bars 5 m apart crawling along the edge
  float rise = pow(1.0 - h, 1.7), foot = smoothstep(0.06, 0.0, h);
  float pulse = 0.72 + 0.28 * sin(uTime * (3.0 + 7.0 * uUrgent));
  float a = clamp((rise * (0.18 + 0.7 * dash) + foot * 0.7) * pulse, 0.0, 0.92) * uFade;
  gl_FragColor = vec4(vec3(1.0, 0.05, 0.02) * uGain, a);        // uGain: as bright as the hour, so it reads as red at noon and does not glare at night
}`;

const along = (g) => g.rotateX(Math.PI / 2);             // three's cylinders stand on Y: lay them along +Z (the nose)

function bomberGeometry() {
  const parts = [
    along(new THREE.CylinderGeometry(1.25, 1.25, 12, 10)).translate(0, 0, 4),            // fuselage
    along(new THREE.CylinderGeometry(0.45, 1.25, 2.4, 10)).translate(0, 0, 11.2),        // nose
    along(new THREE.CylinderGeometry(1.25, 0.4, 9.5, 10)).translate(0, 0.25, -6.75),     // tail boom
    new THREE.BoxGeometry(31, 0.34, 4.6).translate(0, 0.35, 4.2),                        // wing
    new THREE.BoxGeometry(11, 0.24, 2.5).translate(0, 0.7, -10.2),                       // tailplane
    new THREE.BoxGeometry(0.3, 3.6, 2.9).translate(0, 2.3, -10.3),                       // fin
  ];
  for (const x of [-9.4, -4.7, 4.7, 9.4]) parts.push(along(new THREE.CylinderGeometry(0.62, 0.74, 3.8, 8)).translate(x, 0.05, 5.6));
  return mergeGeometries(parts);
}
function bombGeometry() {
  return mergeGeometries([
    along(new THREE.CylinderGeometry(0.4, 0.4, 1.7, 8)), along(new THREE.CylinderGeometry(0.05, 0.4, 0.8, 8)).translate(0, 0, 1.25),
    along(new THREE.CylinderGeometry(0.4, 0.16, 0.7, 8)).translate(0, 0, -1.2),
    new THREE.BoxGeometry(1.0, 0.05, 0.6).translate(0, 0, -1.6), new THREE.BoxGeometry(0.05, 1.0, 0.6).translate(0, 0, -1.6),
  ]);
}

export class AirstrikeFx {
  constructor(gfx, world) {
    this.scene = gfx.scene; this.world = world; this.k = null; this.wall = null; this.planes = null; this.bombs = null;
    this.lead = new THREE.Vector3(); this.flying = false; this.fade = 0; this.ending = false;
    this.wallMat = new THREE.ShaderMaterial({ vertexShader: WALL_VERT, fragmentShader: WALL_FRAG, uniforms: { uTime: { value: 0 }, uUrgent: { value: 0 }, uFade: { value: 0 }, uGain: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.d = new THREE.Object3D(); this.v = new THREE.Vector3();
  }

  /** k: { lane, bombs: [{ x, z, t }], startAt, duration } — bombs get their impact height and time in the air here */
  begin(k) {
    this.clear();
    this.k = k; this.ending = false; this.fade = 0;
    const w = this.world, L = k.lane, drop = (this.dropY = SHELF + A.altitude - 2);
    for (const b of k.bombs) {
      const top = w.raycast(b.x, 90, b.z, 0, -1, 0, 140);
      b.y = top ? top.y : w.surfaceAt(b.x, b.z);
      b.fall = Math.sqrt((2 * Math.max(1, drop - b.y)) / BOMB_GRAVITY);
    }
    // ---- warning walls: one strip of quads per edge, following the ground, left open where a camp's safe circle cuts the lane
    const pos = [], uv = [], cut = A.baseSafeRadius - A.edgeInset, { HW, HD } = WORLD;
    const ok = (x, z) => Math.abs(x) <= HW && Math.abs(z) <= HD && !w.bases.some((b) => Math.hypot(x - b.x, z - b.z) < cut);
    for (const side of [-1, 1]) {
      const ox = -L.uz * side * A.halfWidth, oz = L.ux * side * A.halfWidth;
      for (let s = -40; s < L.len + 40; s += WALL_STEP) {
        const x0 = L.ax + L.ux * s + ox, z0 = L.az + L.uz * s + oz, x1 = x0 + L.ux * WALL_STEP, z1 = z0 + L.uz * WALL_STEP;
        if (!ok(x0, z0) || !ok(x1, z1)) continue;
        const y0 = w.surfaceAt(x0, z0) - 0.4, y1 = w.surfaceAt(x1, z1) - 0.4;
        pos.push(x0, y0, z0, x1, y1, z1, x1, y1 + WALL_H, z1, x0, y0, z0, x1, y1 + WALL_H, z1, x0, y0 + WALL_H, z0);
        uv.push(s, 0, s + WALL_STEP, 0, s + WALL_STEP, 1, s, 0, s + WALL_STEP, 1, s, 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.wall = new THREE.Mesh(g, this.wallMat); this.wall.frustumCulled = false; this.wall.renderOrder = 9;
    this.scene.add(this.wall);
    // ---- bombers and bombs (geometry and materials are made once and kept)
    if (!this.planeGeo) {
      this.planeGeo = bomberGeometry(); this.planeMat = new THREE.MeshStandardMaterial({ color: 0x4b5248, roughness: 0.72, metalness: 0.3 });
      this.bombGeo = bombGeometry(); this.bombMat = new THREE.MeshStandardMaterial({ color: 0x23261f, roughness: 0.6, metalness: 0.4 });
    }
    this.planes = FORMATION.map(() => { const m = new THREE.Mesh(this.planeGeo, this.planeMat); m.visible = false; m.frustumCulled = false; this.scene.add(m); return m; });
    this.bombs = new THREE.InstancedMesh(this.bombGeo, this.bombMat, Math.max(1, k.bombs.length));
    this.bombs.count = 0; this.bombs.frustumCulled = false; this.scene.add(this.bombs);
  }

  /** all clear: the walls fade out; the bombers fly on out of sight by themselves */
  end() { this.ending = true; }

  /** now: room clock (s); daylight: 0 night … 1 day. Returns false once nothing is left to draw. */
  update(now, dt, time, daylight = 1) {
    const k = this.k;
    if (!k) return false;
    const L = k.lane, t = now - k.startAt, u = this.wallMat.uniforms, d = this.d;
    this.fade = Math.max(0, Math.min(1, this.fade + (this.ending ? -dt * 0.7 : dt * 1.5)));
    u.uTime.value = time; u.uFade.value = this.fade; u.uGain.value = 0.5 + 1.4 * daylight; u.uUrgent.value = t > 0 ? 1 : Math.max(0, 1 + t / 8);
    this.wall.visible = this.fade > 0.001;
    // bombers: the leader is always straight above the line of impacts (a falling bomb keeps the aircraft's forward speed)
    const sLead = t * A.speed, y = SHELF + A.altitude;
    this.flying = sLead > -LEAD_IN && sLead < L.len + LEAD_OUT;
    this.planes.forEach((m, i) => {
      m.visible = this.flying;
      if (!this.flying) return;
      const [c, ds] = FORMATION[i], s = sLead + ds, bob = Math.sin(time * 0.7 + i * 2.1);
      m.position.set(L.ax + L.ux * s - L.uz * c, y + bob * 0.8 + (i ? 3 : 0), L.az + L.uz * s + L.ux * c);
      m.rotation.set(0, Math.atan2(L.ux, L.uz), Math.sin(time * 0.5 + i * 1.7) * 0.04, 'YXZ');
    });
    if (this.flying) this.lead.copy(this.planes[0].position);
    // bombs in the air
    let n = 0;
    for (const b of k.bombs) {
      const air = t - (b.t - b.fall);
      if (air < 0 || air >= b.fall) continue;
      const left = b.fall - air, vy = -BOMB_GRAVITY * air;
      d.position.set(b.x - L.ux * A.speed * left, this.dropY - 0.5 * BOMB_GRAVITY * air * air, b.z - L.uz * A.speed * left);
      d.lookAt(this.v.set(d.position.x + L.ux * A.speed, d.position.y + vy, d.position.z + L.uz * A.speed));
      d.updateMatrix(); this.bombs.setMatrixAt(n++, d.matrix);
    }
    this.bombs.count = n; this.bombs.instanceMatrix.needsUpdate = true;
    return this.flying || this.fade > 0.001 || !this.ending;
  }

  clear() {
    if (this.wall) { this.scene.remove(this.wall); this.wall.geometry.dispose(); this.wall = null; }
    if (this.planes) { for (const m of this.planes) this.scene.remove(m); this.planes = null; }
    if (this.bombs) { this.scene.remove(this.bombs); this.bombs.dispose(); this.bombs = null; }
    this.k = null; this.flying = false;
  }
}
