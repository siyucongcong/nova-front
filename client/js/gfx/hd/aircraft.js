// The air raid's aircraft and its bombs, modelled with the kit (hd/build.js). No model files: everything is generated when
// the first raid is announced (a few milliseconds).
//
// The bomber is a twin-jet medium bomber of about 1950: glazed nose for the bomb aimer, fighter-style canopy, shoulder
// wing with the two engines slung under it in long nacelles, tip tanks, swept tail with the tailplane half-way up the fin,
// a gun position in the tail, the bomb bay open (doors hanging, bombs on the rack). 19 m long, 22 m across. It is seen from
// underneath, 80 m up, so that is where the detail is: bay, nacelles, intakes and jet pipes, recognition stripes.
// The bomb is a 250 kg retarded bomb: ogive nose with its fuze, yellow band, lugs, and the four tail brakes that spring
// open on release (open = true) so that it falls steeply and slowly enough to be seen.
//
// Both are returned with the nose towards +Z, up +Y (starboard is -X). `paint` carries per-vertex colours plus `aPaint`
// (1 = camouflaged skin: the material paints it, see aircraftMaterials); `glass` and `glow` are separate, plain geometries.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, ring } from './build.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const lin = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
// what each part is painted with (linear RGB). `paint` is the camouflaged skin; glow* are lights and go through the bloom.
const COLOR = {
  paint: [1, 1, 1], dark: lin(0x121416), metal: lin(0x878b8e), mark: lin(0xd2a91a), radome: lin(0x262827), frame: lin(0x2b3028), rack: lin(0x4a4f48),
  bbody: lin(0x4b5038), bband: lin(0xd8b31c), bfin: lin(0x6a6f72), bfuze: lin(0xa3936a),
  glowJet: [3.2, 1.35, 0.42], glowR: [3.0, 0.16, 0.1], glowG: [0.15, 2.8, 0.55], glowW: [2.6, 2.6, 2.4],
};

// ---- helpers ------------------------------------------------------------------------------------------------------
/** skin a closed body and make sure it faces outwards, whichever way its rows happen to run */
function skinOut(kit, P, o = {}) {
  const c = V(0, 0, 0); let n = 0;
  for (const row of P) for (const p of row) { c.add(p); n++; }
  c.multiplyScalar(1 / n);
  const nj = P[0].length, qj = o.closed ? nj : nj - 1, a = V(), b = V(), f = V(), m = V(); let out = 0;
  for (let i = 0; i < P.length - 1; i++) for (let j = 0; j < qj; j++) {
    const p00 = P[i][j], p10 = P[i + 1][j], p01 = P[i][(j + 1) % nj], p11 = P[i + 1][(j + 1) % nj];
    f.crossVectors(a.subVectors(p11, p00), b.subVectors(p01, p10));
    m.copy(p00).add(p10).add(p01).add(p11).multiplyScalar(0.25).sub(c); out += f.dot(m);
  }
  return kit.skin(P, { ...o, flip: out < 0 });
}
/** half of a fuselage frame, from the keel up to the spine: [[z, y], …] for build.js ring() */
function frame(w, ht, hb, cy, n = 10, e = 2.15) {
  const out = [];
  for (let k = 0; k <= n; k++) { const a = -Math.PI / 2 + (Math.PI * k) / n, c = Math.abs(Math.cos(a)), s = Math.sin(a); out.push([k === 0 || k === n ? 0 : w * Math.pow(c, 2 / e), cy + (s >= 0 ? ht : -hb) * Math.pow(Math.abs(s), 2 / e)]); }
  return out;
}
const CS = [1, 0.86, 0.7, 0.52, 0.36, 0.22, 0.11, 0.04, 0];
const thick = (c, t) => 5 * t * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c * c * c - 0.1036 * c * c * c * c);
/** one aerofoil section as a closed loop of points. le = leading edge; the chord runs towards -x; `up` = 'y' (wing) or 'z' (fin) */
function section(le, chord, t, up = 'y', under = 0.82) {
  const pt = (c, h) => (up === 'y' ? V(le[0] - c * chord, le[1] + h * chord, le[2]) : V(le[0] - c * chord, le[1], le[2] + h * chord));
  const out = CS.map((c) => pt(c, thick(c, t)));
  for (let k = CS.length - 2; k >= 1; k--) out.push(pt(CS[k], -thick(CS[k], t) * under));
  return out;
}

// ---- the bomb ----------------------------------------------------------------------------------------------------------
// built nose towards +x, centred on the origin, 2.75 m long and 0.46 m across (a little over life size, to be seen falling)
function bomb(kit, open) {
  kit.latheX('bbody', [[0.1, -0.95], [0.17, -0.6], [0.23, -0.2], [0.23, 0.62]], 14);
  kit.latheX('bband', [[0.23, 0.62], [0.23, 0.78]], 14);
  kit.latheX('bbody', [[0.23, 0.78], [0.225, 0.95], [0.2, 1.15], [0.155, 1.33], [0.1, 1.45], [0.06, 1.52]], 14);
  kit.latheX('bfuze', [[0.06, 1.52], [0.055, 1.6], [0.035, 1.66], [0.001, 1.68]], 10);
  kit.latheX('bfin', [[0.001, -1.8], [0.085, -1.8], [0.085, -0.95], [0.1, -0.95]], 10);                    // tail tube
  for (const x of [-0.05, 0.42]) kit.box('bfin', 0.09, 0.05, 0.035, x, 0.245, 0);                        // suspension lugs
  for (let k = 0; k < 4; k++) kit.at(0, 0, 0, () => {
    if (open) {
      kit.at(-1.02, 0.09, 0, () => kit.box('bfin', 0.026, 0.84, 0.27, 0, 0.42, 0), 0, 0, 0.32);              // brake plate, swung out
      kit.rod('bfin', [-1.74, 0.08, 0], [-1.2, 0.56, 0], 0.013, 0.013, 5, false);                            // its stay
    } else kit.box('bfin', 0.84, 0.026, 0.27, -1.44, 0.105, 0);                                             // folded along the tail
  }, 0, Math.PI / 4 + (k * Math.PI) / 2);
}

// ---- the bomber --------------------------------------------------------------------------------------------------------
const NOSE0 = 5.4, NOSE1 = 9.6, TAIL0 = -2.6, TAIL1 = -9.5;
/** fuselage frame at station x: half width, height above and depth below the datum, height of the datum */
function body(x) {
  if (x > NOSE0) { const u = Math.min(1, (x - NOSE0) / (NOSE1 - NOSE0)), k = Math.max(0.03, Math.pow(1 - Math.pow(u, 2.2), 0.62)); return [k, k, 1.05 * k, -0.06 * u]; }
  if (x < TAIL0) { const u = (TAIL0 - x) / (TAIL0 - TAIL1); return [1 - 0.7 * Math.pow(u, 1.25), 1 - 0.66 * Math.pow(u, 1.3), 1.05 - 0.79 * Math.pow(u, 0.9), 0.34 * Math.pow(u, 1.2)]; }
  return [1, 1, 1.05, 0];
}

function bomber(kit, lights) {
  // ---- fuselage: glazed nose, bomb bay cut out of the belly (a dark liner inside, so the open bay is not see-through)
  const XS = [9.6, 9.5, 9.3, 9.05, 8.8, 8.4, 8.0, 7.5, 7.0, 6.2, 5.4, 4.0, 2.6, 0.0, -2.6, -3.3, -4.0, -5.0, -6.0, -7.0, -8.0, -9.0, -9.5], NJ = 20;
  const GLASS_TO = 6, BAY = [12, 14];
  const hull = skinOut(kit, XS.map((x) => ring(x, frame(...body(x)))), {
    closed: true, crease: 60, inner: { key: 'dark', d: 0.04 }, capB: 'paint',
    mat: (i, j) => (i >= BAY[0] && i < BAY[1] && (j < 2 || j >= NJ - 2) ? null : i < GLASS_TO && j >= 2 && j < NJ - 2 ? 'glass' : 'paint'),
  });
  for (const i of [2, 4, GLASS_TO]) kit.trim('frame', hull, Array.from({ length: NJ + 1 }, (_, j) => [i, j]), 0.06, 0.014);
  for (const j of [2, 6, 10, 14, 18]) kit.trim('frame', hull, Array.from({ length: GLASS_TO }, (_, i) => [i + 1, j]), 0.05, 0.014);
  // bay: roof beam with four bombs still on it, the two doors hanging open
  kit.box('rack', 4.6, 0.1, 0.16, 0, -0.38, 0);
  for (const x of [1.25, -1.25]) for (const z of [0.3, -0.3]) { kit.box('rack', 0.12, 0.2, 0.06, x, -0.46, z); kit.at(x, -0.72, z, () => bomb(kit, false), 0, 0, 0, 0.62); }
  kit.mirror(() => {
    const arc = (x) => frame(...body(x)).slice(0, 3).map(([z, y]) => V(x, y, z)), rows = [2.56, 0, -2.56].map(arc), h = rows[0][2];
    const m = new THREE.Matrix4().makeTranslation(0, h.y, h.z).multiply(new THREE.Matrix4().makeRotationX(-1.5)).multiply(new THREE.Matrix4().makeTranslation(0, -h.y, -h.z));
    kit.with(m, () => { kit.skin(rows, { key: 'paint' }); kit.skin(rows, { key: 'paint', flip: true }); });
    for (const x of [2.2, -2.2]) kit.rod('metal', [x, -0.5, 0.45], [x, h.y - 0.3, h.z + 0.05], 0.02, 0.02, 5, false);        // door jacks
  });
  // ---- pilot's canopy: a blister on the spine, glass forward, a painted fairing behind
  const CX = [7.35, 7.1, 6.7, 6.2, 5.6, 5.1, 4.6, 4.1], CM = 8;
  const blister = kit.skin(CX.map((x) => {
    const f = Math.max(0.03, x > 6.2 ? Math.pow(Math.max(0, Math.sin((((7.35 - x) / 1.15) * Math.PI) / 2)), 0.8) : Math.pow(Math.max(0, Math.cos((((6.2 - x) / 2.1) * Math.PI) / 2)), 1.2));
    const [, ht, , cy] = body(x), y0 = cy + ht - 0.16, row = [];
    for (let k = 0; k <= CM; k++) { const a = (Math.PI * k) / CM; row.push(V(x, y0 + (0.16 + 0.56 * f) * Math.pow(Math.max(0, Math.sin(a)), 0.8), -0.5 * Math.pow(f, 0.7) * Math.cos(a))); }
    return row;
  }), { crease: 60, mat: (i) => (i < 5 ? 'glass' : 'paint') });
  for (const i of [2, 4, 5]) kit.trim('frame', blister, Array.from({ length: CM + 1 }, (_, j) => [i, j]), 0.05, 0.012);
  kit.trim('frame', blister, [1, 2, 3, 4, 5].map((i) => [i, CM / 2]), 0.04, 0.012);
  // ---- wings, nacelles, tip tanks
  kit.mirror((s) => {
    const WZ = [0.55, 2.2, 3.55, 5.0, 7.0, 9.0, 10.2, 10.6];
    skinOut(kit, WZ.map((z) => { const f = (z - 0.6) / 10; return section([3.3 - 3.15 * f, 0.55 + 0.52 * f, z], 4.6 - 2.7 * f, 0.13 - 0.03 * f); }), { closed: true, key: 'paint', crease: 50, capB: 'paint' });
    kit.at(0, -0.05, 3.55, () => {
      kit.latheX('paint', [[0.36, -2.45], [0.42, -2.3], [0.5, -1.8], [0.6, -0.8], [0.67, 0.6], [0.68, 2.2], [0.64, 3.6], [0.56, 4.5], [0.49, 4.85], [0.44, 4.95]], 20);
      kit.latheX('metal', [[0.44, 4.95], [0.415, 4.98], [0.38, 4.93]], 20);                               // intake lip
      kit.latheX('dark', [[0.38, 4.93], [0.34, 4.4], [0.3, 3.9], [0.001, 3.9]], 20);                      // duct
      kit.latheX('metal', [[0.19, 3.9], [0.18, 4.5], [0.12, 4.9], [0.001, 5.1]], 14);                     // centre body
      kit.latheX('metal', [[0.3, -1.7], [0.34, -2.45], [0.36, -2.45]], 20);                              // jet pipe
      kit.latheX('glowJet', [[0.001, -1.72], [0.3, -1.72]], 16);                                         // what burns inside it
    });
    kit.box('paint', 3.7, 0.5, 0.62, 0.5, 0.4, 3.55, 0.22);                                              // nacelle to wing fairing
    kit.at(-0.6, 1.07, 10.78, () => {
      kit.latheX('paint', [[0.001, -2.0], [0.12, -1.8], [0.26, -1.2], [0.36, -0.3], [0.38, 0.4], [0.335, 1.1]], 14);
      kit.latheX('mark', [[0.335, 1.1], [0.23, 1.6], [0.11, 1.85], [0.001, 1.93]], 14);
      kit.add(s > 0 ? 'glowG' : 'glowR', new THREE.SphereGeometry(0.075, 8, 6).translate(0.2, 0, 0.38));
    });
    kit.rod('metal', [0.75, 1.0, 8.5], [1.9, 1.0, 8.5], 0.028, 0.012, 6);                                 // pitot head
    // tailplane, half-way up the fin
    const TZ = [0, 1.3, 2.6, 3.7, 4.0];
    skinOut(kit, TZ.map((z) => { const h = z / 4; return section([-6.9 - 2.0 * h, 1.9 + 0.5 * h, z], 2.3 - 1.25 * h, 0.09, 'y', 1); }), { closed: true, key: 'paint', crease: 50, capB: 'paint' });
    kit.rod('metal', [-9.65, 0.3, 0.08], [-10.45, 0.3, 0.08], 0.03, 0.022, 6);                           // tail guns
  });
  // ---- fin (yellow tip), tail gun position, radome under the nose, aerial mast
  const FY = [0.5, 1.6, 2.6, 3.6, 4.4, 4.78];
  skinOut(kit, FY.map((y) => { const g = (y - 0.6) / 4.15; return section([-5.4 - 3.0 * g, y, 0], 3.7 - 2.2 * g, 0.09, 'z', 1); }), { closed: true, crease: 50, capB: 'mark', mat: (i) => (i >= 4 ? 'mark' : 'paint') });
  kit.add('glass', new THREE.SphereGeometry(0.31, 12, 8).scale(1.5, 1, 1).translate(-9.5, 0.33, 0));
  kit.add('radome', new THREE.SphereGeometry(0.9, 16, 10).scale(1.15, 0.36, 0.62).translate(6.3, -0.93, 0));
  kit.box('metal', 0.45, 0.5, 0.035, 2.2, 1.2, 0);
  kit.add('glowW', new THREE.SphereGeometry(0.07, 8, 6).translate(-9.3, 4.8, 0));
  kit.add('glowR', new THREE.SphereGeometry(0.08, 8, 6).translate(3.4, -1.07, 0));
  // where the lights are (for the far-off dots the raid draws at night): [x, y, z, colour, kind]  kind 1 = strobe, 2 = jet pipe
  lights.push([0.4, 1.07, -11.16, 'glowR', 0], [0.4, 1.07, 11.16, 'glowG', 0], [-9.3, 4.85, 0, 'glowW', 1], [-2.5, -0.05, 3.55, 'glowJet', 2], [-2.5, -0.05, -3.55, 'glowJet', 2]);
}

// ---- out of the kit: one coloured geometry + glass + glow, nose towards +Z ----------------------------------------------
const TURN = new THREE.Matrix4().makeRotationY(-Math.PI / 2);          // kit +x (the nose) → +Z
function finish(parts, scale = 1) {
  const paint = [], glow = [];
  for (const key in parts) {
    if (key === 'glass') continue;
    const g = parts[key], n = g.attributes.position.count, col = new Float32Array(n * 3), c = COLOR[key];
    if (!c) throw new Error('aircraft.js: no colour for part ' + key);
    for (let i = 0; i < n; i++) col.set(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (key.startsWith('glow')) { glow.push(g); continue; }
    g.setAttribute('aPaint', new THREE.BufferAttribute(new Float32Array(n).fill(key === 'paint' ? 1 : 0), 1));
    paint.push(g);
  }
  const out = { paint: mergeGeometries(paint), glass: parts.glass || null, glow: glow.length ? mergeGeometries(glow) : null };
  for (const k in out) if (out[k]) { out[k].applyMatrix4(TURN); if (scale !== 1) out[k].scale(scale, scale, scale); out[k].computeBoundingSphere(); }
  return out;
}

/** { paint, glass, glow, lights: [{ p: Vector3, color: [r, g, b], kind }] } */
export function bomberParts() {
  const kit = new Kit(), lights = [];
  bomber(kit, lights);
  const out = finish(kit.build());
  out.lights = lights.map(([x, y, z, key, kind]) => ({ p: V(x, y, z).applyMatrix4(TURN), color: COLOR[key], kind }));
  return out;
}
/** the falling bomb (brakes open): one geometry with vertex colours */
export function bombGeometry(scale = 1) {
  const kit = new Kit();
  bomb(kit, true);
  return finish(kit.build(), scale).paint;
}

// ---- materials -----------------------------------------------------------------------------------------------------------
// The skin is painted in the shader from the model's own coordinates, so there is no texture to load and no UV layout:
// two-tone camouflage on top, pale blue-grey underneath, a white band round the rear fuselage and two white recognition
// stripes on each wing (black ones underneath), panel lines that fade out with distance instead of shimmering, streaks of dirt.
const PAINT_VERT_HEAD = /* glsl */`
attribute float aPaint;
varying vec3 vOP; varying vec3 vON; varying float vPaint;`;
const PAINT_FRAG_HEAD = /* glsl */`
varying vec3 vOP; varying vec3 vON; varying float vPaint;
float acH(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float acN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(acH(i), acH(i + vec2(1.0, 0.0)), f.x), mix(acH(i + vec2(0.0, 1.0)), acH(i + vec2(1.0, 1.0)), f.x), f.y); }
float acL(float v, float period, float w){ float d = abs(fract(v / period + 0.5) - 0.5) * period, aa = fwidth(v) + 1e-5; return (1.0 - smoothstep(w, w + aa, d)) * min(1.0, 1.6 * w / aa); }`;
const PAINT_FRAG = /* glsl */`
if (vPaint > 0.5) {
  vec3 n = normalize(vON), p = vOP;
  float blot = acN(p.xz * 0.2 + 3.7) * 0.62 + acN(p.xz * 0.52 + p.y * 0.35) * 0.38;
  vec3 col = mix(vec3(0.060, 0.086, 0.045), vec3(0.135, 0.105, 0.060), smoothstep(0.47, 0.53, blot));
  float under = smoothstep(-0.10, -0.34, n.y + (acN(vec2(p.z * 0.8, p.x)) - 0.5) * 0.14);
  col = mix(col, vec3(0.27, 0.34, 0.39), under);
  float lvl = smoothstep(0.72, 0.86, abs(n.y)), ax = abs(p.x);
  float mark = step(-5.05, p.z) * step(p.z, -4.35) * step(ax, 1.3);
  mark = max(mark, lvl * step(-3.2, p.z) * (step(5.5, ax) * step(ax, 6.1) + step(6.75, ax) * step(ax, 7.35)));
  col = mix(col, mix(vec3(0.74, 0.74, 0.70), vec3(0.74, 0.74, 0.70) * (1.0 - 0.93 * step(1.5, ax)), under), mark);
  float seams = mix(max(acL(p.z, 1.1, 0.01), acL(p.y, 0.7, 0.008)), max(acL(p.x, 1.17, 0.01), acL(p.z + ax * 0.12, 1.36, 0.008)), lvl);
  col *= 1.0 - 0.42 * seams;
  col *= 0.84 + 0.26 * acN(vec2((p.x + p.y) * 2.6, p.z * 0.22));
  diffuseColor.rgb = col;
}`;

/** { paint, glass, glow, bomb }: shared by every aircraft and every bomb */
export function aircraftMaterials() {
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.22, envMapIntensity: 0.9 });
  paint.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + PAINT_VERT_HEAD).replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal; vPaint = aPaint;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + PAINT_FRAG_HEAD).replace('#include <color_fragment>', '#include <color_fragment>' + PAINT_FRAG);
  };
  paint.customProgramCacheKey = () => 'nf-aircraft-paint';
  return {
    paint,
    glass: new THREE.MeshStandardMaterial({ color: 0x0b1318, roughness: 0.1, metalness: 0.65, envMapIntensity: 1.3 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    bomb: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.3, envMapIntensity: 0.8 }),
  };
}
