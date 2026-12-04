// The Vanguard's energy shield: a shallow hexagonal dome of light cells, one class for the first-person view and for the
// other players' figures. What it shows:
//   - a honeycomb that breathes cell by cell, rings of light leaving the hub, a slow diagonal sweep, a lit rim (plus a
//     real Fresnel term where the dome is seen at a slant);
//   - deploy / retract: the cells come on outward from the hub (and go out toward it);
//   - a hit: a ripple that lights whole cells as it passes, and cracks around the point that heal in a couple of seconds;
//   - low energy: the colour drifts to amber, cracks spread from a few weak spots, single cells drop out;
//   - a break: every cell comes loose as a shard and tumbles away.
// First person (opt.fp) is drawn calmer on purpose: dimmer lines, hardly any tint, and a quiet window around the
// crosshair (uClear) — the player looks THROUGH this thing in a fight, and nothing here may flash in his face.
// Brightness follows the exposure (a night scene is exposed 1.6x up, see environment.js), so it never blooms out.
import * as THREE from 'three';

export const SHIELD_GLOW = [0x39b8ff, 0xff5a36];      // faction colours (the same as GLOW in characters.js / viewmodel.js)
const WARN = [0xffb648, 0xffd27a];                    // what each drifts to when the energy runs low
const RINGS = 5, CELLS = RINGS * 0.8660254;           // cell rings around the hub; the outline cuts ring 5 through its centres
const HITS = 4;

const VERT = /* glsl */`
varying vec2 vP; varying vec3 vN, vV;
void main(){ vP = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`;

const FRAG = /* glsl */`
uniform float uTime, uEnergy, uOpen, uBreak, uFP, uGain, uSeed, uCells;
uniform vec3 uColor, uWarn, uClear; uniform vec2 uHub;
uniform vec4 uHits[${HITS}];
varying vec2 vP; varying vec3 vN, vV;
float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hexD(vec2 p){ p = abs(p); return max(dot(p, vec2(0.5, 0.8660254)), p.x); }      // 1 on the flat sides (left / right), corners up and down
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y); }
// broken-glass lines: the borders of a jittered cell pattern, with gaps
float cracks(vec2 p){
  vec2 i = floor(p), f = fract(p); float f1 = 9.0, f2 = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); float n = hash21(i + g + uSeed); vec2 o = g + vec2(n, fract(n * 37.7)) - f; float dd = dot(o, o); if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) f2 = dd; }
  float e = sqrt(f2) - sqrt(f1);
  return smoothstep(mix(0.075, 0.05, uFP) + fwidth(e), 0.0, e) * smoothstep(0.3, 0.55, vnoise(p * 1.7 + 3.0));
}
void main(){
  vec2 p = vP; float d = hexD(p);
  if (d > 1.0) discard;
  // the cell this pixel is in (flat-topped cells, one unit across): gv inside it, id its centre, e 0 at its border .. 0.5 at its centre
  vec2 q = (p * uCells).yx, r = vec2(1.0, 1.7320508), hh = r * 0.5, a = mod(q, r) - hh, b = mod(q - hh, r) - hh, gv = dot(a, a) < dot(b, b) ? a : b, id = (q - gv).yx;
  float e = 0.5 - hexD(gv), aa = fwidth(e) * 1.2, h = hash21(id + uSeed);
  vec2 cp = id / uCells; float cr = length(cp - uHub);      // (uHub: where the projector sits behind the dome)
  // ---- on / off: outward from the hub, cell by cell
  float R = uOpen * 1.5, born = 1.0 - smoothstep(R - 0.2, R - 0.02, cr + h * 0.14), front = 4.0 * born * (1.0 - born);
  // ---- breaking: every cell shrinks away from its neighbours (the shards take over from there)
  float gap = uBreak * (0.16 + 0.34 * h), tile = smoothstep(gap - 0.02, gap + 0.02 + aa, e), tileEdge = step(0.0001, uBreak) * tile * (1.0 - smoothstep(gap + 0.03, gap + 0.09 + aa, e));
  float vis = born * mix(1.0, tile * (1.0 - uBreak), step(0.0001, uBreak));
  if (vis < 0.003) discard;
  float low = 1.0 - smoothstep(0.06, 0.5, uEnergy);
  // ---- the pattern
  float lw = mix(1.0, 0.6, uFP), line = 1.0 - smoothstep(0.022 * lw, 0.034 * lw + aa, e);      // (first person: the cells are a hand wide on screen, so thinner lines)
  float fill = 1.0 - 2.0 * e; fill *= fill;                                  // each cell glows from its border inward
  float tw = 0.5 + 0.5 * sin(uTime * (1.1 + h * 2.2) + h * 50.0);            // … and breathes at its own pace
  float wave = pow(0.5 + 0.5 * sin(cr * 8.5 - uTime * 2.3), 6.0);            // rings of light leaving the hub
  float sw = fract(uTime * 0.17 + uSeed) * 4.2 - 1.6, sq = dot(p, vec2(0.5, 0.8660254)) - sw;
  float sweep = smoothstep(0.34, 0.0, abs(sq)); sweep *= sweep; sweep += 0.6 * smoothstep(0.03, 0.0, abs(sq + 0.42));      // a slow band of light, a thin one ahead of it
  float rim = smoothstep(0.62, 1.0, d); rim *= rim;
  float edge = smoothstep(0.95, 0.975, d) + 0.5 * (1.0 - smoothstep(0.006, 0.014 + fwidth(d), abs(d - 0.9)));
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
  float hub = exp(-cr * cr * 60.0);
  float dead = step(h, low * 0.28) * (0.75 + 0.25 * sin(uTime * 13.0 + h * 90.0));      // cells that have given up
  // ---- hits
  float ring = 0.0, cell = 0.0, flash = 0.0, scar = 0.0;
  for (int i = 0; i < ${HITS}; i++) {
    vec4 H = uHits[i]; if (H.w <= 0.0) continue;
    float t = H.z, rr = t * 1.7 + 0.03, fd = exp(-t * 3.4) * H.w, rp = distance(p, H.xy);
    ring += smoothstep(0.09, 0.0, abs(rp - rr)) * fd;
    cell += smoothstep(0.26, 0.0, abs(distance(cp, H.xy) - rr * 0.9)) * fd;
    flash += exp(-rp * rp * 26.0) * exp(-t * 10.0) * H.w;
    scar = max(scar, smoothstep(0.46, 0.06, rp) * exp(-t * 1.1) * H.w);
  }
  // ---- cracks: around fresh hits, and spreading from three weak spots as the energy runs out
  float weak = 0.0;
  if (low > 0.004) for (int k = 0; k < 3; k++) { float n = hash21(vec2(float(k) * 7.31, uSeed)); vec2 o = (vec2(n, fract(n * 91.7)) - 0.5) * 1.3; weak = max(weak, smoothstep(low * 1.15, low * 1.15 - 0.3, distance(p, o))); }
  float ck = max(scar, weak) > 0.004 ? cracks(p * uCells * 0.8) : 0.0;
  float crack = ck * max(scar, weak);
  // ---- together. First person: quiet around the crosshair, less of everything that moves
  float fp = uFP, clear = mix(1.0, 0.16 + 0.84 * smoothstep(uClear.z * 0.3, uClear.z, distance(p, uClear.xy)), fp);
  float I = line * (0.3 + 0.24 * tw + 0.55 * wave + 1.25 * sweep) + (fill * (0.05 + 0.07 * tw + 0.1 * wave + 0.3 * sweep) + 0.025) * mix(1.0, 0.5, uFP);
  I *= (1.0 - 0.75 * dead) * mix(1.0, 0.7, fp) * clear;
  I += rim * mix(0.5, 0.36, fp) + edge * mix(1.5, 1.0, fp) + fres * mix(0.9, 0.3, fp) + hub * 1.4;
  I += (ring * 0.9 + cell * (0.25 + 0.9 * fill + 0.6 * line)) * mix(1.0, 0.5, fp) * mix(1.0, 0.5 + 0.5 * clear, fp) + front * (0.5 + 1.5 * fill) * mix(1.0, 0.45, fp);
  float W = flash * mix(1.3, 0.4, fp) + crack * mix(1.1, 0.45, fp) + tileEdge * mix(1.6, 0.7, fp) + (1.0 - smoothstep(0.0, 0.12, uBreak)) * step(0.0001, uBreak) * mix(0.5, 0.12, fp);
  float flick = 1.0 - low * mix(0.3, 0.14, fp) * (0.5 + 0.5 * sin(uTime * 21.0) * sin(uTime * 6.7 + 1.3));
  vec3 col = mix(uColor, uWarn, low * 0.8);
  vec3 rgb = (col * I + mix(col, vec3(1.0), 0.55) * W) * flick * vis * uGain;
  // … and a tinted glass under the light: against a sunlit wall or the sky, added light alone washes out, so the lines and the rim also take some of what is behind them
  float al = clamp(mix(0.11, 0.02, fp) + rim * mix(0.22, 0.08, fp) + min(edge, 1.0) * mix(0.5, 0.4, fp) + line * mix(0.4, 0.2, fp) * clear * (1.0 - 0.75 * dead) + hub * 0.3 + crack * 0.3 + cell * 0.06 + front * 0.2, 0.0, 0.85) * vis;
  gl_FragColor = vec4(rgb, al);
}`;

const SHARD_VERT = /* glsl */`
varying vec2 vL;
void main(){ vL = position.xy; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`;
const SHARD_FRAG = /* glsl */`
uniform vec3 uColor; uniform float uFade, uGain; varying vec2 vL;
void main(){ vec2 p = abs(vL); float d = max(dot(p, vec2(0.8660254, 0.5)), p.y) / 0.8660254; gl_FragColor = vec4(uColor * (0.22 + 1.5 * smoothstep(0.62, 1.0, d)) * uFade * uGain, 1.0); }`;

const hexD = (x, y) => { x = Math.abs(x); y = Math.abs(y); return Math.max(x * 0.5 + y * 0.8660254, x); };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _ax = new THREE.Vector3();

// A hexagon (corners up and down, `apothem` to its flat sides) pulled into a shallow dome: the middle stands `bulge` proud
// toward +z * front, the rim lies in z = 0. uv carries the position in apothems, which is what the shader works in.
function domeGeometry(apothem, bulge, front, rings = 10) {
  const Rc = apothem / 0.8660254, pos = [], uv = [], idx = [];
  const vid = (r, i) => (r === 0 ? 0 : 1 + 3 * r * (r - 1) + (((i % (6 * r)) + 6 * r) % (6 * r)));
  for (let r = 0; r <= rings; r++) for (let i = 0; i < Math.max(1, 6 * r); i++) {
    let x = 0, y = 0;
    if (r) { const s = Math.floor(i / r), t = (i % r) / r, a0 = Math.PI / 2 + (s * Math.PI) / 3, a1 = a0 + Math.PI / 3, k = (r / rings) * Rc; x = (Math.cos(a0) * (1 - t) + Math.cos(a1) * t) * k; y = (Math.sin(a0) * (1 - t) + Math.sin(a1) * t) * k; }
    const u = x / apothem, v = y / apothem, d = hexD(u, v);
    pos.push(x, y, front * bulge * (1 - d * d)); uv.push(u, v);
  }
  for (let r = 1; r <= rings; r++) for (let s = 0; s < 6; s++) for (let j = 0; j < r; j++) {
    const a = vid(r, s * r + j), b = vid(r, s * r + j + 1), c = vid(r - 1, s * (r - 1) + j);
    idx.push(c, a, b);
    if (j < r - 1) idx.push(c, b, vid(r - 1, s * (r - 1) + j + 1));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const geos = new Map();
let shardGeo = null;

export class EnergyShield {
  // opt: apothem (m, centre to a flat side), bulge (m), front (+1: the enemy is toward +z, -1: toward -z), fp (first person),
  //      hubY (where the projector is, in apothems above the middle of the dome)
  constructor(team, opt = {}) {
    const ap = (this.apothem = opt.apothem || 0.56), bulge = (this.bulge = opt.bulge ?? ap * 0.16), front = (this.front = opt.front || 1), fp = (this.fp = !!opt.fp);
    this.group = new THREE.Group();
    const hits = []; for (let i = 0; i < HITS; i++) hits.push(new THREE.Vector4(0, 0, 0, 0));
    this.hits = hits; this.hitI = 0;
    const u = (this.u = {
      uTime: { value: 0 }, uEnergy: { value: 1 }, uOpen: { value: 0 }, uBreak: { value: 0 }, uFP: { value: fp ? 1 : 0 }, uGain: { value: 1 }, uSeed: { value: Math.random() * 40 }, uCells: { value: CELLS },
      uColor: { value: new THREE.Color(SHIELD_GLOW[team]) }, uWarn: { value: new THREE.Color(WARN[team]) }, uClear: { value: new THREE.Vector3(0, 0, 0.0001) }, uHub: { value: new THREE.Vector2(0, opt.hubY || 0) }, uHits: { value: hits },
    });
    const key = `${ap}|${bulge}|${front}`;
    if (!geos.has(key)) geos.set(key, domeGeometry(ap, bulge, front));
    // premultiplied "over": the colour is added, the alpha only takes a little of what is behind
    const mat = (this.mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    const plate = (this.plate = new THREE.Mesh(geos.get(key), mat)); plate.renderOrder = 5; plate.frustumCulled = false;
    // (daylight is exposed at 0.6, night at 0.95: the same light would be 1.6x as bright at night — and the eye is on a dark scene then, so first person goes down further)
    plate.onBeforeRender = (renderer) => { const k = Math.min(1, 0.6 / (renderer.toneMappingExposure || 0.6)); u.uGain.value = fp ? k * k * k * k : k * Math.sqrt(k); };
    this.group.add(plate);
    // ---- the shards of a break: one per cell
    shardGeo ||= new THREE.CircleGeometry(1, 6);
    const cells = (this.cells = []), cs = 1 / CELLS;                                  // (centres in apothems)
    for (let qx = -RINGS; qx <= RINGS; qx++) for (let ry = -RINGS; ry <= RINGS; ry++) { const x = qx * 0.8660254 * cs, y = (qx * 0.5 + ry) * cs; if (hexD(x, y) < 0.97) cells.push({ x, y, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, w: 0, T: 1 }); }
    this.su = { uColor: { value: new THREE.Color() }, uFade: { value: 0 }, uGain: u.uGain };
    this.smat = new THREE.ShaderMaterial({ uniforms: this.su, vertexShader: SHARD_VERT, fragmentShader: SHARD_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const sh = (this.shards = new THREE.InstancedMesh(shardGeo, this.smat, cells.length)); sh.frustumCulled = false; sh.visible = false; sh.renderOrder = 6; this.group.add(sh);
    this.open = 0; this.brk = -1; this.energy = 1; this.wasUp = false;
  }
  get busy() { return this.open > 0.002 || this.brk >= 0; }
  setTeam(team) { this.u.uColor.value.set(SHIELD_GLOW[team]); this.u.uWarn.value.set(WARN[team]); }
  reset() { this.open = 0; this.brk = -1; this.shards.visible = false; for (const h of this.hits) h.w = 0; this.u.uOpen.value = 0; this.u.uBreak.value = 0; }
  /** A hit at (x, y) on the dome, in apothems from the hub (right / up as seen by the holder); `k` scales it. */
  hit(x, y, k = 1) {
    const d = hexD(x, y); if (d > 0.86) { x *= 0.86 / d; y *= 0.86 / d; }
    this.hits[this.hitI++ % HITS].set(x, y, 0, k);
  }
  /** A hit that came from `local` (a point in the shield group's own space, e.g. the shooter); anything else: somewhere on the dome. */
  hitFrom(local, k = 1) {
    const z = local ? local.z * this.front : 0;
    if (z > 0.3) { const reach = 0.42 / z; this.hit((local.x * reach) / this.apothem + (Math.random() - 0.5) * 0.3, (local.y * reach) / this.apothem + (Math.random() - 0.5) * 0.3, k); }
    else this.hit((Math.random() - 0.5) * 1.3, (Math.random() - 0.5) * 1.3, k);
  }
  /** The energy is gone: the cells come loose. */
  break() {
    if (this.brk >= 0 || this.open < 0.3) return;
    this.brk = 0; this.su.uColor.value.copy(this.u.uColor.value).lerp(this.u.uWarn.value, 0.8);      // (it breaks when it is empty: the colour it had by then)
    const ap = this.apothem, f = this.front, fp = this.fp;
    for (const c of this.cells) {
      const l = Math.hypot(c.x, c.y) || 1, out = (0.9 + Math.random() * 2.2) * ap * (fp ? 1.5 : 1.8);
      c.vx = (c.x / l) * out + (Math.random() - 0.5) * ap; c.vy = (c.y / l) * out + (0.4 + Math.random() * 1.2) * ap; c.vz = f * (fp ? 0.5 + Math.random() * 1.6 : -0.3 + Math.random() * 1.9) * ap * 1.6;
      c.ax = Math.random() - 0.5; c.ay = Math.random() - 0.5; c.az = (Math.random() - 0.5) * 0.5; c.w = (3 + Math.random() * 9) * (Math.random() < 0.5 ? -1 : 1); c.T = 0.45 + Math.random() * 0.4;
    }
    this.shards.visible = true; this._shards(0);
  }
  _shards(t) {
    const ap = this.apothem, R = (0.5 / CELLS / 0.8660254) * ap * 0.9, g = 3.2 * ap * (this.fp ? 1.2 : 1.8);
    let i = 0;
    for (const c of this.cells) {
      const k = Math.min(1, t / c.T), d = hexD(c.x, c.y), s = R * (1 - k * k);
      _p.set(c.x * ap + c.vx * t, c.y * ap + c.vy * t - 0.5 * g * t * t, this.front * this.bulge * (1 - d * d) + c.vz * t);
      _q.setFromAxisAngle(_ax.set(c.ax, c.ay, c.az).normalize(), c.w * t);
      this.shards.setMatrixAt(i++, _m.compose(_p, _q, _s.set(s, s, s)));
    }
    this.shards.instanceMatrix.needsUpdate = true;
  }
  /** up: raised right now; energy: 0..1 */
  update(dt, time, up, energy) {
    const u = this.u;
    if (this.brk >= 0) {
      this.brk += dt; this.open = 0;
      u.uOpen.value = 1; u.uBreak.value = Math.min(1, this.brk / 0.22);
      this.su.uFade.value = Math.min(1, this.brk / 0.05) * Math.max(0, 1 - this.brk / 0.85) * (this.fp ? 0.6 : 1);
      if (this.brk >= 0.85) { this.brk = -1; this.shards.visible = false; u.uBreak.value = 0; u.uOpen.value = 0; } else this._shards(this.brk);
    } else {
      this.open = up ? Math.min(1, this.open + dt / 0.34) : Math.max(0, this.open - dt / 0.2);
      const o = this.open; u.uOpen.value = up ? 1 - (1 - o) * (1 - o) : o * o;
    }
    this.plate.visible = this.brk < 0 ? this.open > 0.002 : this.brk < 0.22;
    this.energy += (energy - this.energy) * Math.min(1, dt * 7); u.uEnergy.value = this.energy;
    u.uTime.value = time;
    for (const h of this.hits) if (h.w > 0) { h.z += dt; if (h.z > 3.2) h.w = 0; }
    this.wasUp = up;
  }
  dispose() { this.mat.dispose(); this.smat.dispose(); this.shards.dispose(); }
}
