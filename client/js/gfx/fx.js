// Combat effects: GPU-instanced billboards (smoke / fire / sparks), tracers, decals, flashes, shells, grenades.
// What an explosion leaves behind (smouldering craters, hanging dust, drifting battle haze, ash) lives in aftermath.js.
import * as THREE from 'three';
import { KIND } from '/shared/world.js';
import { ATMO } from './atmosphere.js';
import { PUFF, WISP } from './puffs.js';
import { Aftermath } from './aftermath.js';

const NL = 4;      // lights that can shine on smoke: the three pooled flashes and the nearest fire

// One quad per particle, turned to the camera. Sprite frames 0-3 come from T.particles (soft blob, flash, spark streak,
// shock ring), frames 4-7 from T.puffs (billowing smoke with a surface to light, see puffs.js).
//  - smoke is lit: a sunny and a shaded side, creases between the billows, a bright rim when the sun is behind it, the
//    glow of flashes and fires near it, and its own heat while it is young (aSRF.w)
//  - with SOFT (the scene's depth buffer is at hand, see renderer.js) a puff fades out where it meets the ground or a wall
//    instead of being cut off along a hard line; without it the depth test does the cutting
//  - everything fades out just in front of the eye, so walking through a cloud never slaps a sprite across the screen
const VERT = /* glsl */`
attribute vec3 aPos; attribute vec4 aCol; attribute vec4 aSRF; // size, rotation, frame, heat
varying vec2 vUv; varying vec4 vCol; varying vec4 vQ; varying vec4 vMisc; varying vec3 vLit; varying vec4 vSun; varying vec2 vFade;
uniform float uFog; uniform vec4 uSun; uniform vec4 uLamp[${NL}]; uniform vec3 uLampCol[${NL}];
void main(){
  vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), u = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float c = cos(aSRF.y), s = sin(aSRF.y);
  vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
  vec4 mv = viewMatrix * vec4(aPos + (r * q.x + u * q.y) * aSRF.x, 1.0);
  gl_Position = projectionMatrix * mv;
  float f = aSRF.z, puff = step(3.5, f); f -= puff * 4.0;
  vUv = (uv + vec2(mod(f, 2.0), 1.0 - floor(f * 0.5))) * 0.5; vCol = aCol;
  vQ = vec4(q * 2.0, c, s);                                        // where on the sprite (view axes, -1..1) and its turn
  float d = length(mv.xyz);
  vMisc = vec4(puff, 1.0 - exp(-uFog * uFog * d * d), -mv.z, aSRF.w);
  vec3 sv = mat3(viewMatrix) * uSun.xyz;
  vSun = vec4(sv, uSun.w * pow(max(dot(normalize(mv.xyz), sv), 0.0), 7.0));     // w: looking toward the sun through the smoke
  float n1 = clamp(aSRF.x * 0.8, 0.25, 9.0);      // a cloud is seen from outside: the puffs around the eye are not drawn (see also Aftermath._fill)
  vFade = vec2(smoothstep(n1 * 0.45, n1, -mv.z), clamp(aSRF.x * 0.28, 0.05, 2.2));   // fade near the eye, softness against surfaces (m)
  vec3 lit = vec3(0.0);
  for (int i = 0; i < ${NL}; i++) { vec3 dl = uLamp[i].xyz - aPos; lit += uLampCol[i] / (1.0 + dot(dl, dl) * uLamp[i].w); }
  vLit = min(lit, vec3(3.0));
  if (vFade.x <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);     // too close to be seen at all: do not rasterize it either
}`;
const FRAG = /* glsl */`
uniform sampler2D tMap, tPuff; uniform vec3 uFogColor, uLight; uniform float uAdd;
#ifdef SOFT
uniform sampler2D tDepth; uniform vec2 uRes, uNF;
#endif
varying vec2 vUv; varying vec4 vCol; varying vec4 vQ; varying vec4 vMisc; varying vec3 vLit; varying vec4 vSun; varying vec2 vFade;
void main(){
  bool puff = vMisc.x > 0.5;
  float a = vCol.a * vFade.x;
#ifdef SOFT
  float zb = texture2D(tDepth, gl_FragCoord.xy * uRes).x, sz = uNF.x * uNF.y / (uNF.y - zb * (uNF.y - uNF.x));
  a *= clamp((sz - vMisc.z) / vFade.y, 0.0, 1.0);
  if (a < 0.003) discard;                     // behind a wall: done, before the costlier half of the shader
#endif
  vec4 t = puff ? texture2D(tPuff, vUv) : texture2D(tMap, vUv);
  a *= t.a;
  if (a < 0.003) discard;
  if (uAdd > 0.5) { gl_FragColor = vec4(vCol.rgb * (puff ? vec3(0.35 + 0.65 * t.b) : t.rgb) * a * (1.0 - vMisc.y), 1.0); return; }
  vec3 col;
  if (puff) {
    vec2 g = t.rg * 2.0 - 1.0; g = vec2(g.x * vQ.z - g.y * vQ.w, g.x * vQ.w + g.y * vQ.z);
    float w = clamp(dot(normalize(vec3(vQ.xy * 0.55 + g, 0.8)), vSun.xyz) * 0.5 + 0.5, 0.0, 1.0);
    col = vCol.rgb * uLight * t.b * mix(0.58, 1.55, w * w * (3.0 - 2.0 * w));     // smoke and dust are only as bright as the hour
    col += uLight * vSun.w * 0.22 * (1.0 - 0.75 * t.a);
  } else col = vCol.rgb * t.rgb * uLight;
  col += vLit * min(1.0, 0.3 + 1.4 * max(vCol.r, max(vCol.g, vCol.b))) * (puff ? t.b : 1.0);
  float h = vMisc.w;      // heat: the whole puff glows while it is fresh, then only the creases between its billows
  col += mix(vec3(1.7, 0.4, 0.06), vec3(3.0, 1.5, 0.45), min(h, 1.0)) * h * (h * h * 1.2 + (puff ? (1.0 - t.b) * 2.2 : 0.3)) * (0.3 + 0.7 * t.a);
  gl_FragColor = vec4(mix(col, uFogColor, vMisc.y), a);
}`;

const BUCKETS = 1024;
class Billboards {
  /** o: { fog, wind, lamps: { pos, col }, sun, puffs, soft }; sorted: draw far to near (alpha-blended smoke needs it) */
  constructor(scene, tex, max, additive, o, sorted = false) {
    this.max = max; this.n = 0; this.W = o.wind; this.sorted = sorted;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aSRF = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPos', this.aPos); g.setAttribute('aCol', this.aCol); g.setAttribute('aSRF', this.aSRF);
    g.instanceCount = 0;
    this.geo = g;
    const fog = o.fog, soft = o.soft;
    const uniforms = { tMap: { value: tex }, tPuff: { value: o.puffs || tex }, uFogColor: { value: fog.color }, uFog: { value: fog.density }, uLight: { value: fog.tint || new THREE.Vector3(1, 1, 1) }, uAdd: { value: additive ? 1 : 0 }, uSun: { value: o.sun }, uLamp: { value: o.lamps.pos }, uLampCol: { value: o.lamps.col } };
    if (soft) { uniforms.tDepth = soft.tDepth; uniforms.uRes = soft.uRes; uniforms.uNF = soft.uNF; }
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, defines: soft ? { SOFT: 1 } : {}, transparent: true, depthWrite: false, depthTest: !soft, uniforms, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = additive ? 11 : 10;
    scene.add(this.mesh);
    // simulation state (struct of arrays). Set after emit() when wanted: wind (0..1+: how quickly the particle is carried
    // along by the wind), heat (glows by itself, 1 = strongly) and cool (how fast that dies, 1/s), hold (share of the life
    // spent at full strength before the fade begins), pale (how much lighter it grows with age: 1 = twice as light at the
    // end — soot thins to grey; left black, thin smoke in front of the sky just reads as a dark blue stain)
    const F = (k) => new Float32Array(max * k);
    this.p = F(3); this.v = F(3); this.life = F(1); this.age = F(1); this.s0 = F(1); this.s1 = F(1); this.rot = F(1); this.rv = F(1); this.col = F(4); this.grav = F(1); this.drag = F(1); this.frame = F(1); this.fin = F(1);
    this.wind = F(1); this.heat = F(1); this.cool = F(1); this.hold = F(1); this.pale = F(1);
    this.scalars = [this.life, this.age, this.s0, this.s1, this.rot, this.rv, this.grav, this.drag, this.frame, this.fin, this.wind, this.heat, this.cool, this.hold, this.pale];
    if (sorted) { this.order = new Uint16Array(max); this.bk = new Uint16Array(max); this.cnt = new Uint32Array(BUCKETS + 1); }
  }
  /** returns the particle's index (for the optional fields above) */
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, frame = 0, grav = 0, drag = 0, fadeIn = 0.02) {
    let i = this.n;
    if (i >= this.max) i = (Math.random() * this.max) | 0; else this.n++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z; this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.life[i] = life; this.age[i] = 0; this.s0[i] = s0; this.s1[i] = s1; this.rot[i] = Math.random() * 6.28;
    this.rv[i] = ((Math.random() - 0.5) * 1.6) / (1 + Math.max(s0, s1) * 0.3);      // big clouds turn slowly
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = a; this.grav[i] = grav; this.drag[i] = drag; this.frame[i] = frame; this.fin[i] = fadeIn;
    this.wind[i] = 0; this.heat[i] = 0; this.cool[i] = 0; this.hold[i] = 0; this.pale[i] = 0;
    return i;
  }
  update(dt, camera) {
    const p = this.p, v = this.v, W = this.W, S = this.scalars;
    for (let i = 0; i < this.n; i++) {
      const age = (this.age[i] += dt);
      if (age >= this.life[i]) { // swap-remove
        const l = --this.n;
        if (i !== l) {
          for (let k = 0; k < 3; k++) { p[i * 3 + k] = p[l * 3 + k]; v[i * 3 + k] = v[l * 3 + k]; }
          for (let k = 0; k < 4; k++) this.col[i * 4 + k] = this.col[l * 4 + k];
          for (let k = 0; k < S.length; k++) S[k][i] = S[k][l];
        }
        i--; continue;
      }
      const dr = Math.max(0, 1 - this.drag[i] * dt), wk = this.wind[i];
      let vx = v[i * 3] * dr, vz = v[i * 3 + 2] * dr;
      if (wk > 0) { const f = Math.min(1, wk * dt); vx += (W.x - vx) * f; vz += (W.z - vz) * f; }
      v[i * 3] = vx; v[i * 3 + 1] = v[i * 3 + 1] * dr - this.grav[i] * dt; v[i * 3 + 2] = vz;
      p[i * 3] += vx * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += vz * dt;
      this.rot[i] += this.rv[i] * dt;
      if (this.heat[i] > 0) this.heat[i] = Math.max(0, this.heat[i] * (1 - this.cool[i] * dt) - 0.02 * dt);
    }
    const n = this.n;
    this.geo.instanceCount = n;
    if (!n) return;
    // far to near, by a counting sort on view depth (buckets get finer toward the eye): unsorted alpha-blended puffs of
    // different tones swap places from frame to frame, which reads as flicker in a cloud
    let ord = null;
    if (this.sorted && camera) {
      const e = camera.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], cx = e[12], cy = e[13], cz = e[14], cnt = this.cnt, bk = this.bk;
      ord = this.order; cnt.fill(0);
      for (let i = 0; i < n; i++) {
        const d = (p[i * 3] - cx) * fx + (p[i * 3 + 1] - cy) * fy + (p[i * 3 + 2] - cz) * fz;
        const b = d > 0 ? BUCKETS - 1 - Math.min(BUCKETS - 1, (Math.sqrt(d) * 36) | 0) : BUCKETS - 1;
        bk[i] = b; cnt[b + 1]++;
      }
      for (let b = 0; b < BUCKETS; b++) cnt[b + 1] += cnt[b];
      for (let i = 0; i < n; i++) ord[cnt[bk[i]]++] = i;
    }
    const P = this.aPos.array, C = this.aCol.array, A = this.aSRF.array, col = this.col;
    for (let k = 0; k < n; k++) {
      const i = ord ? ord[k] : k, t = this.age[i] / this.life[i], g = 1 - (1 - t) * (1 - t), h = this.hold[i], u = t <= h ? 0 : (t - h) / (1 - h);
      P[k * 3] = p[i * 3]; P[k * 3 + 1] = p[i * 3 + 1]; P[k * 3 + 2] = p[i * 3 + 2];
      const pk = 1 + this.pale[i] * t;
      C[k * 4] = col[i * 4] * pk; C[k * 4 + 1] = col[i * 4 + 1] * pk; C[k * 4 + 2] = col[i * 4 + 2] * pk;
      C[k * 4 + 3] = col[i * 4 + 3] * Math.min(1, this.age[i] / this.fin[i]) * (1 - u) * (1 - u * u);
      A[k * 4] = this.s0[i] + (this.s1[i] - this.s0[i]) * g; A[k * 4 + 1] = this.rot[i]; A[k * 4 + 2] = this.frame[i]; A[k * 4 + 3] = this.heat[i];
    }
    for (const a of [this.aPos, this.aCol, this.aSRF]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }   // upload the live part only
  }
}

const rr = (a, b) => a + Math.random() * (b - a);
const puff = () => PUFF + ((Math.random() * 3) | 0);
// what a blast or a bullet throws up from each kind of ground
const DUST = { [KIND.WOOD]: [0.6, 0.5, 0.37], [KIND.STONE]: [0.58, 0.57, 0.54], [KIND.SAND]: [0.64, 0.56, 0.4], [KIND.DIRT]: [0.44, 0.37, 0.28] };

export class Fx {
  constructor(gfx, T, world, env) {
    this.world = world; this.scene = gfx.scene; this.env = env; this.gfx = gfx;
    const fog = { color: gfx.scene.fog.color, density: gfx.scene.fog.density, tint: gfx.scene.fog.tint };
    // The wind every plume, dust cloud and ember leans with. It wanders a little (update()); a: heading, s: speed in m/s.
    this.wind = { x: 1.25, z: 0.5, a: 0.38, s: 1.35, t: 0 };
    this.lamps = { pos: [], col: [] }; for (let i = 0; i < NL; i++) { this.lamps.pos.push(new THREE.Vector4(0, -999, 0, 1)); this.lamps.col.push(new THREE.Vector3()); }
    this.sun = new THREE.Vector4(0.4, 0.5, 0.76, 1);
    // particles go to their own scene when the renderer has one (drawn after the world, against its depth buffer)
    const o = { fog, wind: this.wind, lamps: this.lamps, sun: this.sun, puffs: T.puffs, soft: gfx.fxSoft || null }, pscene = gfx.fxScene || gfx.scene;
    this.smoke = new Billboards(pscene, T.particles, 3600, false, o, true);
    this.glow = new Billboards(pscene, T.particles, 1800, true, o);
    this.onShake = null; this.onImpactNear = null;
    // tracers
    this.TR = 160;
    this.tracerMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.1, 1.3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }), this.TR);
    this.tracerMesh.frustumCulled = false; this.tracerMesh.count = 0; this.scene.add(this.tracerMesh);
    this.tracers = [];
    // decals (bullet holes + scorch marks), ring buffers
    const dm = (tex, n, size) => { const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), n); m.count = 0; m.frustumCulled = false; m.renderOrder = 2; this.scene.add(m); return { m, n, i: 0 }; };
    this.holes = dm(T.hole, 220, 0.15); this.scorch = dm(T.scorch, 110, 1);      // (an air raid alone leaves some 50 scorch marks)
    // pooled flash lights
    this.lights = [];
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffb060, 0, 60, 1.6); this.scene.add(l); this.lights.push({ l, t: 0, dur: 0.1, peak: 0, glow: 0 }); }
    this.fireSrc = { x: 0, y: 0, z: 0, s: 0, score: 0, t: 9 };      // the fire that lights the smoke around it (fireLight)
    this.shells = []; this.grenades = [];
    this.shellGeo = new THREE.BoxGeometry(0.12, 0.12, 2.6); this.shellMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 3.5, 1.4), fog: false });
    this.nadeGeo = new THREE.SphereGeometry(0.07, 8, 6); this.nadeMat = new THREE.MeshStandardMaterial({ color: 0x1c2218, roughness: 0.6 });
    this.d = new THREE.Object3D(); this.q = new THREE.Quaternion(); this.v1 = new THREE.Vector3(); this.v2 = new THREE.Vector3(); this.zAxis = new THREE.Vector3(0, 0, 1);
    this.cam = new THREE.Vector3();
    this.acc = { col: 0, flash: 2, mote: 0 }; this.glare = 0;
    this.after = new Aftermath(this, world);
  }

  flash(x, y, z, intensity, dur, color = 0xffb060) {
    let best = this.lights[0];
    for (const L of this.lights) if (L.t >= L.dur) { best = L; break; } else if (L.peak * (1 - L.t / L.dur) < best.peak * (1 - best.t / best.dur)) best = L;
    best.l.position.set(x, y, z); best.l.color.set(color); best.t = 0; best.dur = dur; best.peak = intensity;
  }
  /** a fire burning at (x, y, z), strength s (1 = a burning vehicle): the strongest one near the camera lights the smoke around it */
  fireLight(x, y, z, s) {
    const f = this.fireSrc, d2 = (x - this.cam.x) ** 2 + (y - this.cam.y) ** 2 + (z - this.cam.z) ** 2, score = s / (1 + d2 / 900);
    const same = Math.abs(f.x - x) + Math.abs(f.z - z) < 1.5;
    if (!same && f.t < 0.5 && score < f.score * 1.3) return;
    f.x = x; f.y = y; f.z = z; f.s = s; f.score = score; f.t = 0;
  }

  // ---- bullets
  tracer(ax, ay, az, bx, by, bz, onArrive) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz);
    if (len < 0.5 || this.tracers.length >= this.TR) { onArrive && onArrive(); return; }
    this.tracers.push({ ax, ay, az, dx: dx / len, dy: dy / len, dz: dz / len, len, t: Math.min(2.5, len * 0.2), onArrive });
  }
  muzzle(x, y, z, dx, dy, dz, big = false) {
    const s = big ? 2.6 : 0.55, S = this.smoke;
    this.glow.emit(x + dx * 0.15 * s, y + dy * 0.15 * s, z + dz * 0.15 * s, 0, 0, 0, big ? 0.12 : 0.05, s * 0.8, s * 1.3, 3.2, 2.2, 1.1, 1, 1, 0, 0, 0.001);
    const j = S.emit(x + dx * 0.3, y + dy * 0.3, z + dz * 0.3, dx * 2 + rr(-0.4, 0.4), dy * 2 + rr(0.2, 0.8), dz * 2 + rr(-0.4, 0.4), big ? 2.6 : 0.7, 0.2 * s, 1.5 * s, 0.75, 0.74, 0.72, big ? 0.5 : 0.22, puff(), -0.3, 2.5);
    S.wind[j] = 0.6;
    if (big) {
      this.flash(x, y, z, 900, 0.12);
      // the blast of a tank gun lifts the dust around the muzzle; it hangs for a moment and drifts off
      for (let i = 0; i < 10; i++) { const k = S.emit(x, y - 0.5, z, rr(-5, 5), rr(0, 1.5), rr(-5, 5), rr(1.6, 3.2), 0.8, 4.4, 0.52, 0.46, 0.38, 0.4, puff(), -0.1, 1.6); S.wind[k] = 0.5; }
    }
  }
  // a window pane bursting: shards thrown both ways, a puff of glass dust
  glass(g) { this.burst(g, 26, [0.78, 0.88, 0.94], [0.04, 0.09], [0.82, 0.86, 0.9, 0.22]); }
  // a door giving way: the boards themselves are rigid bodies (gfx/fixtures.js); this adds the dust and fine splinters
  splinters(d, side = 1) { this.burst({ x: d.x, y: d.y, z: d.z, w: d.w, h: d.h, nx: d.nx * side, nz: d.nz * side }, 14, [0.5, 0.38, 0.26], [0.03, 0.07], [0.55, 0.47, 0.38, 0.45]); }
  burst(g, n, c, size, dust) {
    const S = this.smoke;
    for (let i = 0; i < n; i++) {
      const u = rr(-0.5, 0.5) * g.w, v = rr(-0.5, 0.5) * g.h, sp = rr(0.6, 4) * (Math.random() < 0.65 ? -1 : 0.7), k = rr(0.7, 1.15);
      S.emit(g.x - g.nz * u, g.y + v, g.z + g.nx * u, g.nx * sp + rr(-1, 1), rr(-0.5, 2.2), g.nz * sp + rr(-1, 1), rr(0.5, 1.0), rr(size[0], size[1]), 0.03, c[0] * k, c[1] * k, c[2] * k, 1, 1, 12, 0.5, 0.001);
    }
    S.emit(g.x, g.y, g.z, -g.nx * 0.6, 0.3, -g.nz * 0.6, 0.9, g.w * 0.5, g.w * 1.7, dust[0], dust[1], dust[2], dust[3], puff(), 0, 1.5);
  }
  impact(x, y, z, nx, ny, nz, kind, decal = true) {
    const S = this.smoke, G = this.glow;
    if (decal && kind !== KIND.DIRT && kind !== KIND.SAND) this.decal(this.holes, x, y, z, nx, ny, nz, 1);
    if (kind === KIND.METAL) { for (let i = 0; i < 7; i++) G.emit(x, y, z, nx * rr(2, 9) + rr(-4, 4), ny * rr(2, 9) + rr(-2, 5), nz * rr(2, 9) + rr(-4, 4), rr(0.12, 0.35), 0.1, 0.03, 3.5, 2.4, 1.0, 1, 1, 14, 1, 0.001); S.emit(x, y, z, nx, ny + 0.5, nz, 0.5, 0.1, 0.6, 0.5, 0.5, 0.5, 0.3, puff()); return; }
    const c = DUST[kind] || [0.36, 0.28, 0.2];
    for (let i = 0; i < 3; i++) { const j = S.emit(x + nx * 0.1, y + ny * 0.1, z + nz * 0.1, nx * rr(0.6, 2.4) + rr(-0.6, 0.6), ny * rr(0.6, 2.4) + rr(0.2, 1.3), nz * rr(0.6, 2.4) + rr(-0.6, 0.6), rr(0.5, 1.2), 0.12, rr(0.7, 1.4), c[0], c[1], c[2], 0.5, puff(), 1.2, 2.2); S.wind[j] = 0.4; }
    for (let i = 0; i < 4; i++) S.emit(x, y, z, nx * rr(1, 4) + rr(-2, 2), ny * rr(1, 4) + rr(1, 4), nz * rr(1, 4) + rr(-2, 2), rr(0.35, 0.7), 0.045, 0.03, c[0] * 0.6, c[1] * 0.6, c[2] * 0.6, 1, 1, 12, 0.5, 0.001);
    if (kind === KIND.STONE && Math.random() < 0.5) G.emit(x, y, z, nx * 3 + rr(-3, 3), ny * 3 + rr(0, 3), nz * 3 + rr(-3, 3), 0.15, 0.08, 0.02, 3, 2.2, 1, 1, 1, 12, 1, 0.001);
  }
  bodyHit(x, y, z) { for (let i = 0; i < 3; i++) this.smoke.emit(x, y, z, rr(-1, 1), rr(0, 1.2), rr(-1, 1), rr(0.25, 0.45), 0.08, rr(0.35, 0.6), 0.5, 0.2, 0.17, 0.55, 0, 2, 3); }
  decal(pool, x, y, z, nx, ny, nz, s) {
    const d = this.d;
    d.position.set(x + nx * 0.012, y + ny * 0.012, z + nz * 0.012); this.q.setFromUnitVectors(this.zAxis, this.v1.set(nx, ny, nz)); d.quaternion.copy(this.q); d.rotateZ(Math.random() * 6.28); d.scale.setScalar(s); d.updateMatrix();
    pool.m.setMatrixAt(pool.i, d.matrix); pool.i = (pool.i + 1) % pool.n; pool.m.count = Math.min(pool.n, pool.m.count + 1); pool.m.instanceMatrix.needsUpdate = true;
  }

  // ---- explosions
  // The burst itself, a few seconds long: flash, fireball, sparks, the smoke that rolls out of the fireball (glowing at
  // first), a ring of dust along the ground, earth and fragments thrown up. What stays behind afterwards is the
  // aftermath's business. Far blasts (most of an air raid) are drawn with fewer particles.
  explosion(x, y, z, size = 0) { // 0 grenade, 1 shell, 2 vehicle / aerial bomb
    const k = [0.75, 1.25, 1.9][size] || 1, S = this.smoke, G = this.glow;
    const g = this.world.surfaceAt(x, z);
    // fewer particles for a blast far away, and for one that goes off in air already thick with smoke (nobody could tell)
    const d = Math.hypot(x - this.cam.x, y - this.cam.y, z - this.cam.z), lod = (d < 110 ? 1 : d < 220 ? 0.65 : 0.4) * Math.max(0.35, Math.min(1, 1 - (this.after.fillSoon - 3) / 6)), N = (n) => Math.max(1, Math.round(n * lod));
    const hit = this.world.raycast(x, y + 0.8, z, 0, -1, 0, 5), dust = DUST[hit ? hit.k : KIND.DIRT] || DUST[KIND.DIRT];
    // a barrage must not strobe the screen: the first flash is full strength, those that follow within a second or two are dimmer
    // (and after dark, when the eye is wide open, every flash is gentler: the exposure is high then and a full one whites out the screen)
    const day = this.env && this.env.daylight != null ? this.env.daylight : 1, dim = (0.45 + 0.55 * day) / (1 + this.glare * 0.55); this.glare += k / (1 + (d / 45) ** 2);
    this.flash(x, y + 1.5, z, 2600 * k * dim, 0.28);
    G.emit(x, y + 0.4, z, 0, 0, 0, 0.14, 2 * k, 9 * k, 3.4, 2.6, 1.6, dim, 1, 0, 0, 0.001);
    // fireball: lumps of flame that swell, rise and burn out
    for (let i = N(10); i > 0; i--) { const a = Math.random() * 6.28, r = rr(0, 1.4) * k; G.emit(x + Math.cos(a) * r, y + rr(0.2, 1.6) * k, z + Math.sin(a) * r, Math.cos(a) * rr(1, 5), rr(2, 7), Math.sin(a) * rr(1, 5), rr(0.3, 0.6), 1.2 * k, 3.6 * k, 3.0, 1.35, 0.35, 0.95, puff(), -2, 2.4, 0.001); }
    for (let i = N(24); i > 0; i--) { const a = Math.random() * 6.28, up = rr(4, 17) * k, o = rr(3, 13) * k; G.emit(x, y + 0.3, z, Math.cos(a) * o, up, Math.sin(a) * o, rr(0.4, 1.1), 0.22, 0.05, 3.5, 2.0, 0.6, 1, 2, 16, 0.6, 0.001); }
    // the smoke is born inside the fireball: still glowing as it rolls out, black once it has cooled, leaning with the wind as it climbs
    // (half of it shoots up into a cap, half stays low as the foot of the column)
    for (let i = N(16); i > 0; i--) {
      const a = Math.random() * 6.28, r = rr(0, 1.6) * k, cap = i & 1;
      const j = S.emit(x + Math.cos(a) * r, y + rr(0.3, 2.2) * k, z + Math.sin(a) * r, Math.cos(a) * rr(0.5, 3), (cap ? rr(4.5, 8) : rr(0.8, 3.2)) * k, Math.sin(a) * rr(0.5, 3), rr(3.0, 5.4), 1.6 * k, (cap ? rr(5.5, 8.5) : rr(4, 6.5)) * k, 0.15, 0.14, 0.13, 0.86, puff(), cap ? -0.5 : -0.25, cap ? 0.9 : 1.2, 0.12);
      S.heat[j] = rr(0.6, 1.3); S.cool[j] = 3.2; S.wind[j] = 0.45; S.hold[j] = 0.45; S.pale[j] = 1.5;
    }
    for (let i = N(k > 1.5 ? 11 : 16), n = i; i > 0; i--) { const a = (i / n) * 6.28 + rr(-0.2, 0.2), sp = rr(7, 13) * k; const j = S.emit(x, g + 0.35, z, Math.cos(a) * sp, rr(0.3, 1.6), Math.sin(a) * sp, rr(1.4, 2.5), 1.2 * k, rr(4, 6.5) * k, dust[0], dust[1], dust[2], 0.6, puff(), 0.3, 2.6, 0.05); S.wind[j] = 0.3; S.hold[j] = 0.3; }
    // earth and fragments: flung up, falling back
    for (let i = N(12); i > 0; i--) { const a = Math.random() * 6.28, sp = rr(3, 10) * k; S.emit(x, g + 0.2, z, Math.cos(a) * sp, rr(6, 15) * k, Math.sin(a) * sp, rr(0.9, 1.7), 0.28, 0.14, 0.22, 0.17, 0.12, 1, 1, 17, 0.2, 0.001); }
    for (let i = N(7); i > 0; i--) S.emit(x + rr(-0.6, 0.6) * k, g + 0.4, z + rr(-0.6, 0.6) * k, rr(-2.6, 2.6) * k, rr(7, 13) * k, rr(-2.6, 2.6) * k, rr(1.3, 2.1), 0.9 * k, rr(2.4, 3.8) * k, dust[0] * 0.55, dust[1] * 0.52, dust[2] * 0.48, 0.75, puff(), 12, 0.7, 0.04);
    G.emit(x, g + 0.25, z, 0, 0, 0, 0.3, 2 * k, 20 * k, 1.6, 1.2, 0.8, 0.5 * (0.1 + 0.9 * day), 3, 0, 0, 0.001);   // (the pressure ring would glare against a night sky)
    if (y - g < 2.5) this.decal(this.scorch, x, g + 0.03, z, 0, 1, 0, 6 * k);
    this.after.blast(x, y, z, k, g, d, dust);
    if (this.onShake) this.onShake(Math.min(1.4, (26 * k) / (d + 6)), d);
  }
  // the wider war: smoke columns beyond the map edge, artillery flashes on the horizon, flak overhead, dust in the sun
  ambient(dt, cam, time) {
    const c = cam.position, dl = this.env && this.env.daylight != null ? 0.12 + 0.88 * this.env.daylight : 1, A = this.acc;   // sunlit dust needs a sun
    A.col -= dt;
    if (A.col <= 0) {
      A.col = 0.45;
      for (const [x, z] of [[-520, 150], [540, -90], [-60, 470], [130, -500], [600, 260], [-610, -240]]) this.smoke.emit(x + rr(-6, 6), 14, z + rr(-6, 6), rr(1.2, 2.2), rr(5, 8), rr(0.3, 0.9), rr(22, 30), 22, 95, 0.1, 0.1, 0.11, 0.42, puff(), -0.02, 0.06, 3);
    }
    A.flash -= dt;
    if (A.flash <= 0) {
      A.flash = rr(1.2, 5.5);
      const a = rr(0, 6.283), r = rr(650, 1000), x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      if (Math.random() < 0.6) { this.glow.emit(x, rr(15, 60), z, 0, 0, 0, rr(0.1, 0.22), rr(90, 160), rr(140, 220), 3.4, 2.4, 1.3, 0.75, 0, 0, 0, 0.03); }
      else { const y = rr(170, 320), r2 = rr(380, 700), fx = c.x + Math.cos(a) * r2, fz = c.z + Math.sin(a) * r2; this.glow.emit(fx, y, fz, 0, 0, 0, 0.09, 9, 16, 3.5, 2.6, 1.5, 1, 1, 0, 0, 0.01); for (let i = 0; i < 3; i++) this.smoke.emit(fx + rr(-3, 3), y + rr(-3, 3), fz + rr(-3, 3), rr(-0.6, 0.6), rr(-0.3, 0.4), rr(-0.6, 0.6), rr(5, 9), 5, 17, 0.1, 0.1, 0.1, 0.5, puff(), 0.02, 0.4, 0.15); }
    }
    // dust motes in the light, close to the eye (a steady 110 a second whatever the frame rate)
    A.mote = Math.min(6, A.mote + dt * 110);
    for (; A.mote >= 1; A.mote--) { const j = this.glow.emit(c.x + rr(-7, 7), c.y + rr(-1.4, 2.2), c.z + rr(-7, 7), rr(-0.12, 0.12), rr(-0.05, 0.08), rr(-0.12, 0.12), rr(2, 3.5), 0.011, 0.011, 0.75 * dl, 0.66 * dl, 0.5 * dl, 0.5, 0, 0, 0, 0.7); this.glow.wind[j] = 0.12; }
  }
  // long-burning wreck: rolling black smoke, flames and sparks when close
  fire(x, y, z, s, near) {
    const S = this.smoke, G = this.glow;
    const j = S.emit(x + rr(-0.5, 0.5) * s, y + 0.4, z + rr(-0.5, 0.5) * s, rr(-0.3, 0.3), rr(2.2, 3.4), rr(-0.3, 0.3), rr(4, 7), 0.9 * s, 5.8 * s, 0.09, 0.085, 0.08, 0.55, puff(), -0.05, 0.25, 0.4);
    S.wind[j] = 0.7; S.hold[j] = 0.15; S.pale[j] = 1.2;
    if (!near) return;
    S.heat[j] = rr(0.1, 0.45); S.cool[j] = 2.2;
    const f = G.emit(x + rr(-0.6, 0.6) * s, y - 0.25, z + rr(-0.6, 0.6) * s, rr(-0.2, 0.2), rr(1.2, 2.4), rr(-0.2, 0.2), rr(0.25, 0.55), 0.8 * s, 0.15 * s, 3.2, 1.5, 0.35, 0.9, 0, 0, 0.5, 0.05);
    G.wind[f] = 0.5;
    if (Math.random() < 0.25) this.ember(x + rr(-0.5, 0.5) * s, y, z + rr(-0.5, 0.5) * s);
    this.fireLight(x, y, z, s);
  }
  /** a glowing fleck carried up by the heat and off with the wind */
  ember(x, y, z) {
    const G = this.glow, j = G.emit(x, y, z, rr(-0.7, 0.7), rr(1.2, 3.4), rr(-0.7, 0.7), rr(1.6, 3.8), 0.06, 0.025, 3.6, 1.7, 0.45, 1, 0, -0.35, 0.3, 0.01);
    G.wind[j] = 0.9;
  }
  wreckSmoke(x, y, z) {
    const S = this.smoke, j = S.emit(x + rr(-0.8, 0.8), y, z + rr(-0.8, 0.8), rr(-0.4, 0.4), rr(2.4, 4.2), rr(-0.4, 0.4), rr(4.5, 8), 1.4, rr(6, 10), 0.09, 0.09, 0.09, 0.75, puff(), -0.25, 0.25, 0.4);
    S.wind[j] = 0.7; S.heat[j] = rr(0.1, 0.5); S.cool[j] = 2; S.hold[j] = 0.15; S.pale[j] = 1.2;
    if (Math.random() < 0.6) { const f = this.glow.emit(x + rr(-0.7, 0.7), y - 0.4, z + rr(-0.7, 0.7), 0, rr(1.5, 3), 0, rr(0.3, 0.6), 1.3, 0.5, 2.8, 1.1, 0.25, 0.8, 0, 0, 0, 0.05); this.glow.wind[f] = 0.4; }
    if (Math.random() < 0.12) this.ember(x + rr(-0.7, 0.7), y, z + rr(-0.7, 0.7));
    this.fireLight(x, y, z, 1.2);
  }
  trackDust(group, speed) {
    for (const sx of [-1.4, 1.4]) { this.v1.set(sx, 0.2, 3.4).applyMatrix4(group.matrixWorld); const j = this.smoke.emit(this.v1.x, this.v1.y, this.v1.z, rr(-0.6, 0.6), rr(0.4, 1.4), rr(-0.6, 0.6), rr(1.4, 2.8), 0.7, rr(2.6, 4.4), 0.47, 0.4, 0.31, Math.min(0.42, speed * 0.04), puff(), -0.1, 0.8, 0.12); this.smoke.wind[j] = 0.6; }
  }
  dustRing(x, y, z, r, strong) {
    const n = strong ? 26 : 14;
    for (let i = 0; i < n; i++) { const a = (i / n) * 6.28, sp = r * rr(1.2, 2.1); const j = this.smoke.emit(x, y + 0.25, z, Math.cos(a) * sp, rr(0.2, 1.4), Math.sin(a) * sp, rr(1.0, 1.9), 0.7, rr(2.4, 4), 0.5, 0.43, 0.33, strong ? 0.62 : 0.4, puff(), 0.2, 2.8, 0.04); this.smoke.wind[j] = 0.35; }
    if (strong) { this.glow.emit(x, y + 0.2, z, 0, 0, 0, 0.32, 1.5, r * 2.6, 0.7, 1.5, 2.6, 0.75, 3, 0, 0, 0.001); if (this.onShake) this.onShake(0.7, 0); }
  }
  dashTrail(x, y, z, team) { const c = team ? [2.6, 0.7, 0.3] : [0.4, 1.4, 2.8]; this.glow.emit(x + rr(-0.2, 0.2), y + rr(0.5, 1.5), z + rr(-0.2, 0.2), 0, 0, 0, 0.3, 0.9, 0.2, c[0], c[1], c[2], 0.6, 0, 0, 0, 0.001); }
  // own: on the player's own shield, half a metre from his eyes — sparks only, no burst of light in his face (the shield shows the hit itself)
  shieldSpark(x, y, z, team, own) {
    const c = team ? [3, 0.9, 0.4] : [0.6, 1.9, 3.4];
    if (own) { for (let i = 0; i < 5; i++) this.glow.emit(x, y, z, rr(-4, 4), rr(-2, 4), rr(-4, 4), rr(0.12, 0.28), 0.06, 0.015, c[0] * 0.6, c[1] * 0.6, c[2] * 0.6, 1, 1, 9, 1, 0.001); return; }
    this.glow.emit(x, y, z, 0, 0, 0, 0.16, 0.3, 1.5, c[0], c[1], c[2], 0.9, 3, 0, 0, 0.001);
    for (let i = 0; i < 6; i++) this.glow.emit(x, y, z, rr(-5, 5), rr(-2, 5), rr(-5, 5), rr(0.15, 0.35), 0.1, 0.02, c[0], c[1], c[2], 1, 1, 9, 1, 0.001);
    this.flash(x, y, z, 120, 0.1, team ? 0xff6a40 : 0x50c8ff);
  }

  // ---- projectiles drawn for other players' tanks / NPC grenades (damage is server side)
  shell(ox, oy, oz, dx, dy, dz, speed, gravity) {
    const m = new THREE.Mesh(this.shellGeo, this.shellMat); this.scene.add(m);
    this.shells.push({ m, x: ox, y: oy, z: oz, vx: dx * speed, vy: dy * speed, vz: dz * speed, g: gravity, t: 0 });
  }
  grenade(ax, ay, az, bx, by, bz, dur) {
    const m = new THREE.Mesh(this.nadeGeo, this.nadeMat); this.scene.add(m);
    this.grenades.push({ m, ax, ay, az, bx, by, bz, dur, t: 0 });
  }

  update(dt, camera) {
    this.cam.copy(camera.position);
    // the wind swings slowly about its usual heading and breathes in gusts
    const W = this.wind; W.t += dt;
    W.a = 0.38 + 0.5 * Math.sin(W.t * 0.021) + 0.18 * Math.sin(W.t * 0.067 + 1.3); W.s = 1.35 + 0.4 * Math.sin(W.t * 0.05 + 0.7) + 0.18 * Math.sin(W.t * 0.31);
    W.x = Math.cos(W.a) * W.s; W.z = Math.sin(W.a) * W.s;
    this.after.update(dt, camera);
    this.glare *= Math.exp(-dt / 1.1);
    // the lights that shine on smoke: each flash (with a short afterglow, so that a string of blasts does not strobe the
    // cloud), and the fire that matters most to this camera
    const LP = this.lamps.pos, LC = this.lamps.col, dayDim = 1 - 0.65 * (this.env && this.env.daylight != null ? this.env.daylight : 1);   // next to the sun a flash is a small light
    for (let i = 0; i < 3; i++) {
      const L = this.lights[i];
      if (L.t < L.dur) { L.t += dt; L.l.intensity = L.peak * Math.max(0, 1 - L.t / L.dur); } else L.l.intensity = 0;
      const I = Math.min(5.5, L.l.intensity / 900);
      if (I >= L.glow) { L.glow = I; const r = 3.5 + Math.sqrt(I) * 3; LP[i].set(L.l.position.x, L.l.position.y, L.l.position.z, 1 / (r * r)); LC[i].set(L.l.color.r, L.l.color.g, L.l.color.b); }
      else { L.glow *= Math.exp(-dt / 0.22); if (L.glow < 0.01) L.glow = 0; }
      const cm = Math.max(LC[i].x, LC[i].y, LC[i].z, 1e-4); LC[i].multiplyScalar((L.glow * 0.85 * dayDim) / cm);
    }
    const f = this.fireSrc; f.t += dt;
    if (f.t < 0.6) { const fl = f.s * (0.82 + 0.18 * Math.sin(W.t * 11.3) * Math.sin(W.t * 7.1 + 1)), r = 5.5 * Math.sqrt(f.s); LP[3].set(f.x, f.y, f.z, 1 / (r * r)); LC[3].set(0.52 * fl, 0.21 * fl, 0.06 * fl); }      // (a fire is a small light next to the sun: it shows after dark)
    else { LC[3].set(0, 0, 0); f.score = 0; }
    this.sun.set(ATMO[0], ATMO[1], ATMO[2], ATMO[3]);
    this.smoke.update(dt, camera); this.glow.update(dt, camera);
    // tracers fly at ~480 m/s with a short visible streak
    let n = 0;
    const d = this.d;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.t += 480 * dt;
      if (t.t >= t.len) { this.tracers.splice(i, 1); t.onArrive && t.onArrive(); continue; }
      const seg = Math.min(16, t.t, t.len * 0.5), mid = t.t - seg / 2;
      d.position.set(t.ax + t.dx * mid, t.ay + t.dy * mid, t.az + t.dz * mid);
      d.quaternion.setFromUnitVectors(this.zAxis, this.v1.set(t.dx, t.dy, t.dz));
      const w = 0.018 + Math.min(0.05, d.position.distanceTo(this.cam) * 0.0009);
      d.scale.set(w, w, seg); d.updateMatrix();
      this.tracerMesh.setMatrixAt(n++, d.matrix);
    }
    this.tracerMesh.count = n; this.tracerMesh.instanceMatrix.needsUpdate = true;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.t += dt; s.vy -= s.g * dt;
      const nx = s.x + s.vx * dt, ny = s.y + s.vy * dt, nz = s.z + s.vz * dt, l = Math.hypot(s.vx, s.vy, s.vz) * dt;
      const hit = l > 0 && this.world.raycast(s.x, s.y, s.z, (nx - s.x) / l, (ny - s.y) / l, (nz - s.z) / l, l);
      s.x = nx; s.y = ny; s.z = nz;
      s.m.position.set(nx, ny, nz); s.m.lookAt(nx + s.vx, ny + s.vy, nz + s.vz);
      if (hit || s.t > 6) { this.scene.remove(s.m); this.shells.splice(i, 1); }
    }
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.t += dt;
      const k = Math.min(1, g.t / g.dur), arc = Math.sin(k * Math.PI) * (3 + g.dur * 2);
      g.m.position.set(g.ax + (g.bx - g.ax) * k, g.ay + (g.by - g.ay) * k + arc, g.az + (g.bz - g.az) * k);
      if (k >= 1) { this.scene.remove(g.m); this.grenades.splice(i, 1); }
    }
  }
}
