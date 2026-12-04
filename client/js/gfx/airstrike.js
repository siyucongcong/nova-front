// Air raid, the part drawn in the world: red warning walls along both edges of the lane, the stream of bombers (one
// behind the other, a few seconds apart), the bombs on their way down. The explosions are the ordinary ones (server 'x'
// events → Fx.explosion). Timing comes from the room clock, so every client sees the same bomb over the same roof at the
// same moment. The aircraft and the bomb are modelled in hd/aircraft.js; they are drawn instanced (one draw call per
// material for all the aircraft, one for all the bombs), so a raid of eleven aircraft costs four draw calls.
import * as THREE from 'three';
import { WORLD } from '/shared/world.js';
import { AIRSTRIKE as A, bombRun, laneCoords } from '/shared/airstrike.js';
import { bomberParts, bombGeometry, aircraftMaterials } from './hd/aircraft.js';

const WALL_H = 12, WALL_STEP = 4;
const LEAD_IN = 1100, LEAD_OUT = 1500;                   // an aircraft is drawn from this far before the lane to this far past it (m)
const SHELF = 1.2;                                       // level of the village (world.js YV)
const MAX_PLANES = 24;                                   // (planStrike never sends more)
const BAY = 1.3;                                         // the bombs leave this far below the aircraft's datum (m)
const BOMB_SCALE = 1.15, FALL_POW = 1.7;                 // height lost goes with (time in the air) ^ FALL_POW: slow at first, steep at the end
const CLIMB_AFTER = 140, CLIMB = 0.00016;                // past the lane the aircraft pull up: height += CLIMB * (metres past) ^ 2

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

/** a soft round dot for the far-off lights */
function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

export class AirstrikeFx {
  constructor(gfx, world) {
    this.scene = gfx.scene; this.world = world; this.k = null; this.wall = null; this.air = null; this.bombs = null; this.dots = null;
    this.near = { d: 1e9, closing: 0 }; this.flying = false; this.fade = 0; this.ending = false;
    this.wallMat = new THREE.ShaderMaterial({ vertexShader: WALL_VERT, fragmentShader: WALL_FRAG, uniforms: { uTime: { value: 0 }, uUrgent: { value: 0 }, uFade: { value: 0 }, uGain: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.d = new THREE.Object3D(); this.v = new THREE.Vector3(); this.run = bombRun();
  }

  /** aircraft, bombs and lights are built once, at the first alert, and kept: instanced meshes that are simply empty between raids */
  build() {
    const parts = bomberParts(), mat = (this.mat = aircraftMaterials());
    const inst = (geo, m, n) => { const x = new THREE.InstancedMesh(geo, m, n); x.count = 0; x.frustumCulled = false; this.scene.add(x); return x; };
    this.air = ['paint', 'glass', 'glow'].map((key) => inst(parts[key], mat[key], MAX_PLANES));
    this.air[0].castShadow = true;
    this.lights = parts.lights;
    const n = MAX_PLANES * this.lights.length, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.dots = new THREE.Points(g, new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, vertexColors: true, map: dotTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.dots.frustumCulled = false; g.setDrawRange(0, 0); this.scene.add(this.dots);
    this.bombGeo = bombGeometry(BOMB_SCALE);
  }

  /** k: { lane, sorties: [{ t0, c, alt }], bombs: [{ x, z, t, k }], startAt, duration } — bombs get their impact height and release point here */
  begin(k) {
    this.clear();
    this.k = k; this.ending = false; this.fade = 0;
    const w = this.world, L = k.lane;
    for (const b of k.bombs) {
      const top = w.raycast(b.x, 90, b.z, 0, -1, 0, 140), so = k.sorties[b.k];
      b.y = top ? top.y : w.surfaceAt(b.x, b.z);
      b.h0 = SHELF + A.altitude + so.alt - BAY;                 // released here, under the aircraft that carries it …
      b.dc = laneCoords(L, b.x, b.z).c - so.c;                  // … and this far to the side of its track by the time it lands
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
    if (!this.air) this.build();
    if (!this.bombs || this.bombs.instanceMatrix.count < k.bombs.length) {
      if (this.bombs) { this.scene.remove(this.bombs); this.bombs.dispose(); }
      this.bombs = new THREE.InstancedMesh(this.bombGeo, this.mat.bomb, Math.max(160, k.bombs.length));
      this.bombs.frustumCulled = false; this.scene.add(this.bombs);
    }
    this.bombs.count = 0;
  }

  /** all clear: the walls fade out; the aircraft still in sight fly on and climb away by themselves */
  end() { this.ending = true; }

  /** now: room clock (s); daylight: 0 night … 1 day; cam: the camera. Returns false once nothing is left to draw. */
  update(now, dt, time, daylight = 1, cam = null) {
    const k = this.k;
    if (!k) return false;
    const L = k.lane, t = now - k.startAt, u = this.wallMat.uniforms, d = this.d, v = this.v, R = this.run;
    this.fade = Math.max(0, Math.min(1, this.fade + (this.ending ? -dt * 0.7 : dt * 1.5)));
    u.uTime.value = time; u.uFade.value = this.fade; u.uGain.value = 0.5 + 1.4 * daylight; u.uUrgent.value = t > 0 ? 1 : Math.max(0, 1 + t / 8);
    this.wall.visible = this.fade > 0.001;
    // ---- aircraft: each flies its own track straight down the lane, level, then pulls up and away
    const yaw = Math.atan2(L.ux, L.uz), night = 1 - Math.min(1, Math.max(0, daylight)), pos = this.dots.geometry.attributes.position, col = this.dots.geometry.attributes.color;
    let n = 0, m = 0, nearD = 1e9, closing = 0;
    for (let i = 0; i < k.sorties.length && n < MAX_PLANES; i++) {
      const so = k.sorties[i], s = (t - so.t0) * A.speed;
      if (s < -LEAD_IN || s > L.len + LEAD_OUT) continue;
      const e = Math.max(0, s - L.len - CLIMB_AFTER);
      d.position.set(L.ax + L.ux * s - L.uz * so.c, SHELF + A.altitude + so.alt + CLIMB * e * e + Math.sin(time * 0.9 + i * 2.1) * 0.5, L.az + L.uz * s + L.ux * so.c);
      d.rotation.set(-Math.atan(2 * CLIMB * e), yaw, Math.sin(time * 0.6 + i * 1.7) * 0.035, 'YXZ');
      d.updateMatrix();
      for (const mesh of this.air) mesh.setMatrixAt(n, d.matrix);
      n++;
      // how the lights look from here: navigation lights and the strobe only show in the dark, the jet pipes only from behind
      let behind = 0;
      if (cam) {
        v.subVectors(cam.position, d.position); const dist = v.length() || 1, along = (v.x * L.ux + v.z * L.uz) / dist;
        if (dist < nearD) { nearD = dist; closing = along; }
        behind = Math.max(0, -along);
      }
      for (const li of this.lights) {
        const g = li.kind === 2 ? behind * (0.3 + 0.7 * night) : li.kind === 1 ? ((time * 0.9 + i * 0.37) % 1 < 0.09 ? night * 1.4 : 0) : night * 0.75;
        v.copy(li.p).applyMatrix4(d.matrix); pos.setXYZ(m, v.x, v.y, v.z); col.setXYZ(m, li.color[0] * g, li.color[1] * g, li.color[2] * g); m++;
      }
    }
    for (const mesh of this.air) { mesh.count = n; mesh.instanceMatrix.needsUpdate = true; }
    this.dots.geometry.setDrawRange(0, m); pos.needsUpdate = true; col.needsUpdate = true;
    this.flying = n > 0; this.near.d = nearD; this.near.closing = closing;
    // ---- bombs in the air. Retarded bombs: released level at the aircraft's speed, the tail brakes kill most of that within a
    // second or two and they come down steeply (shared/airstrike.js bombRun: the server times the blasts by the same curve).
    const ek = Math.exp(-A.drag), span = 1 - ek;
    n = 0;
    for (const b of k.bombs) {
      const air = t - (b.t - R.fall);
      if (air < 0) break;                                       // (sorted by t: nothing after this one has been released yet)
      if (air >= R.fall) continue;
      const q = air / R.fall, eq = Math.exp(-A.drag * q), back = (R.back * (eq - ek)) / span, side = b.dc * (1 - q), drop = b.h0 - b.y;
      d.position.set(b.x - L.ux * back + L.uz * side, b.h0 - drop * Math.pow(q, FALL_POW), b.z - L.uz * back - L.ux * side);
      const vh = (R.back * A.drag * eq) / span / R.fall, vy = (-drop * FALL_POW * Math.pow(q, FALL_POW - 1)) / R.fall;
      d.lookAt(v.set(d.position.x + L.ux * vh, d.position.y + vy, d.position.z + L.uz * vh));
      d.rotateZ(air * 1.6 + b.x);
      d.updateMatrix(); this.bombs.setMatrixAt(n++, d.matrix);
    }
    this.bombs.count = n; this.bombs.instanceMatrix.needsUpdate = true;
    return this.flying || this.fade > 0.001 || !this.ending;
  }

  clear() {
    if (this.wall) { this.scene.remove(this.wall); this.wall.geometry.dispose(); this.wall = null; }
    if (this.air) { for (const mesh of this.air) mesh.count = 0; this.dots.geometry.setDrawRange(0, 0); }
    if (this.bombs) this.bombs.count = 0;
    this.k = null; this.flying = false; this.near.d = 1e9;
  }
}
