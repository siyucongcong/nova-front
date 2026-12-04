// River craft for the Huangpu, modelled properly: the sampans that crowd the quay (planked hull with a square bow, mat
// awning on hoops, the long sculling oar), the cargo lighters (decked barge, hatches under roped tarpaulins, tyre
// fenders, a hut aft) and the steam tug (sheered hull, deckhouse with portholes, wheelhouse, raked funnel, towing gear).
// Local frame: +x towards the bow, y = 0 on the waterline. Each builder returns { material name: geometry }.
import * as THREE from 'three';
import { Kit, ring, lerp } from './build.js';
import { spline } from './cars.js';
import { boxUV } from './facades.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** flat convex plate through the points (fan about the first), facing the side the points run anticlockwise from */
function plate(kit, key, pts) {
  const P = [], n = new THREE.Vector3().subVectors(pts[1], pts[0]).cross(new THREE.Vector3().subVectors(pts[2], pts[0])).normalize(), N = [];
  for (let k = 1; k < pts.length - 1; k++) for (const p of [pts[0], pts[k], pts[k + 1]]) { P.push(p.x, p.y, p.z); N.push(n.x, n.y, n.z); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2));
  kit.add(key, g);
}
const tyre = (kit, x, y, z) => { kit.add('rubber', new THREE.TorusGeometry(0.3, 0.11, 7, 14).translate(x, y, z)); kit.rod('rope', [x, y + 0.3, z], [x, y + 0.75, z - Math.sign(z) * 0.1], 0.012, 0.012, 4, false); };
const finish = (kit, scale = {}) => { const out = kit.build(); for (const k in out) if (scale[k]) boxUV(out[k], scale[k]); return out; };

export function sampanParts() {
  const kit = new Kit(), XS = [-3.1, -2.8, -2.2, -1.4, -0.5, 0.4, 1.3, 2.1, 2.7, 3.1], t = 0.045;
  const wb = spline([[-3.1, 0.4], [-1.5, 0.58], [0.5, 0.6], [2.2, 0.42], [3.1, 0.25]]), ws = spline([[-3.1, 0.56], [-1.5, 0.76], [0.5, 0.78], [2.2, 0.58], [3.1, 0.36]]);
  const b = spline([[-3.1, 0.14], [-2, -0.1], [0, -0.2], [1.8, -0.08], [3.1, 0.3]]), sh = spline([[-3.1, 0.66], [-1.5, 0.44], [0.3, 0.38], [2, 0.52], [3.1, 0.9]]);
  const half = (x) => [[0, b(x)], [wb(x), b(x)], [lerp(wb(x), ws(x), 0.55), lerp(b(x), sh(x), 0.5)], [ws(x), sh(x)], [ws(x) - t, sh(x)], [lerp(wb(x), ws(x), 0.55) - t, lerp(b(x), sh(x), 0.5) + 0.01], [wb(x) - t, b(x) + t], [0, b(x) + t]];
  const hull = kit.skin(XS.map((x) => ring(x, half(x))), { key: 'wood', closed: true, crease: 34 });
  for (const [x, s] of [[-3.1, -1], [3.1, 1]]) { const o = [V(x, b(x), -wb(x)), V(x, b(x), wb(x)), V(x, sh(x), ws(x)), V(x, sh(x), -ws(x))]; plate(kit, 'wood', s > 0 ? o : o.slice().reverse()); kit.box('woodD', 0.06, 0.07, ws(x) * 2 + 0.08, x, sh(x) + 0.01, 0); }
  // rubbing strake, frames, thwarts, floor boards
  const nr = half(0).length * 2 - 2; for (const j of [3, nr - 3]) kit.trim('woodD', hull, XS.map((_, i) => [i, j]), 0.07, 0.03);
  for (const x of [-2.2, -1.4, -0.5, 0.4, 1.3, 2.1]) kit.mirror(() => kit.rod('woodD', [x, b(x) + t, wb(x) - t], [x, sh(x) - 0.02, ws(x) - t - 0.01], 0.022, 0.022, 4, false));
  for (const x of [-2.5, 1.7, 2.6]) kit.box('woodD', 0.2, 0.035, ws(x) * 2 - 0.06, x, sh(x) - 0.06, 0);
  for (let i = 0; i < 5; i++) kit.box('wood', 4.6, 0.02, 0.19, -0.2, -0.1, -0.42 + i * 0.21);
  // mat awning over bamboo hoops amidships
  const A0 = -1.5, A1 = 0.9, rows = [];
  for (let k = 0; k <= 6; k++) { const x = lerp(A0, A1, k / 6), row = [], sag = k % 2 ? 0.985 : 1; for (let a = 0; a <= 10; a++) { const th = (a / 10) * Math.PI; row.push(V(x, sh(x) - 0.02 + Math.sin(th) * 0.78 * sag, Math.cos(th) * (ws(x) + 0.02) * sag)); } rows.push(row); }
  kit.skin(rows, { key: 'mat', crease: 50, flip: true, inner: { key: 'mat', d: 0.012 } });
  for (const k of [0, 2, 4, 6]) kit.tube('bamboo', rows[k].map((p) => [p.x, p.y + 0.012, p.z]), 0.016, 5, false, 0.2);
  for (const z of [-0.4, 0, 0.4]) kit.rod('bamboo', [A0 - 0.06, rows[0][5].y + (z ? -0.1 : 0.02), z], [A1 + 0.06, rows[6][5].y + (z ? -0.1 : 0.02), z], 0.014, 0.014, 5);
  // the yuloh on its pin, a punting pole, a coil of line, baskets, an anchor stone
  kit.rod('woodD', [-2.6, 0.72, 0.18], [-5.3, -0.25, 0.75], 0.03, 0.022, 6); kit.box('woodD', 1.1, 0.02, 0.16, -5.5, -0.34, 0.8); kit.rod('woodD', [-2.95, 0.64, 0.2], [-2.95, 0.82, 0.2], 0.02, 0.02, 5);
  kit.rod('bamboo', [-1.9, 0.5, -0.66], [2.9, 1.0, -0.3], 0.022, 0.018, 6);
  kit.add('rope', new THREE.TorusGeometry(0.16, 0.04, 5, 14).rotateX(Math.PI / 2).translate(2.3, 0.6, 0.05)); kit.add('rope', new THREE.TorusGeometry(0.13, 0.04, 5, 14).rotateX(Math.PI / 2).translate(2.3, 0.66, 0.05));
  for (const [x, z, r] of [[1.25, 0.2, 0.2], [1.3, -0.22, 0.17], [-2.0, -0.2, 0.18]]) kit.latheY('mat', [[r * 0.7, 0], [r, 0.12], [r, 0.3], [r * 0.9, 0.32], [r * 0.88, 0.3], [r * 0.6, 0.04], [0.001, 0.04]], 12, x, -0.08, z);
  return finish(kit, { wood: 2, woodD: 2, mat: 2 });
}

export function lighterParts() {
  const kit = new Kit(), L = 9.5, XS = [-9.5, -9.2, -8.5, -7.2, -5, -2, 2, 5, 7.2, 8.5, 9.2, 9.5];
  const w = spline([[-9.5, 0.9], [-8.8, 2.0], [-7, 2.55], [0, 2.6], [7, 2.55], [8.8, 2.0], [9.5, 0.9]]), b = spline([[-9.5, 0.7], [-8, -0.3], [-6, -0.6], [6, -0.6], [8, -0.3], [9.5, 0.7]]), sh = spline([[-9.5, 1.55], [-6, 1.3], [0, 1.25], [6, 1.3], [9.5, 1.6]]);
  const half = (x) => { const W = w(x), B = b(x), S = sh(x); return [[0, B], [W * 0.7, B], [W * 0.93, B + 0.14], [W, B + 0.45], [W, S - 0.16], [W + 0.07, S - 0.14], [W + 0.07, S - 0.02], [W, S], [W - 0.05, S + 0.14], [W - 0.2, S + 0.14], [W - 0.22, S + 0.02], [0, S + 0.06]]; };
  const hull = kit.skin(XS.map((x) => ring(x, half(x))), { key: 'hull', closed: true, capA: 'hull', capB: 'hull', crease: 30, mat: (i, jj) => { const n = 12, q = jj < n - 1 ? jj : 2 * (n - 1) - 1 - jj; return q >= 10 ? 'deck' : q >= 4 && q <= 6 ? 'rail' : 'hull'; } });
  kit.box('boot', 17.6, 0.24, 5.0, 0, 0.06, 0);                                               // weed and red lead along the waterline
  // hatches under roped tarpaulins
  for (const [x, len, h] of [[-3.4, 5.4, 1.15], [3.2, 5.8, 0.95]]) {
    kit.box('hull', len + 0.3, 0.4, 3.9, x, 1.5, 0);
    const rows = []; for (let k = 0; k <= 8; k++) { const xx = x - len / 2 - 0.12 + (k / 8) * (len + 0.24), e = Math.min(1, Math.min(k, 8 - k) / 1.2), row = []; for (let a = 0; a <= 8; a++) { const u = a / 8 * 2 - 1, bump = 0.06 * Math.sin(k * 2.1 + a * 1.3); row.push(V(xx, 1.66 + (h * (0.62 + 0.38 * Math.cos(u * 1.4)) + bump) * (0.25 + 0.75 * e) * (Math.abs(u) > 0.99 ? 0 : 1), u * 2.02)); } rows.push(row); }
    kit.skin(rows, { key: 'tarp', crease: 44, flip: true }); for (const end of [0, 8]) plate(kit, 'tarp', end ? rows[8] : rows[0].slice().reverse());
    for (const k of [2, 4, 6]) kit.tube('rope', rows[k].map((p) => [p.x, p.y + 0.02, p.z * 1.005]), 0.018, 4, false, 0.3);
  }
  // hut aft, with a stovepipe; tiller and rudder head; bitts; fenders
  kit.box('hut', 2.6, 1.7, 3.0, -7.3, 2.25, 0); kit.box('hutRoof', 3.0, 0.08, 3.4, -7.3, 3.14, 0); kit.box('hutRoof', 3.0, 0.05, 1.7, -7.3, 3.2, 0, 0.02);
  for (const s of [-1, 1]) { kit.box('dark', 0.7, 0.5, 0.03, -7.0, 2.5, s * 1.51); kit.box('hutRoof', 0.8, 0.05, 0.05, -7.0, 2.78, s * 1.52); kit.box('hutRoof', 0.8, 0.05, 0.05, -7.0, 2.22, s * 1.52); }
  kit.box('dark', 0.03, 1.4, 0.7, -5.99, 2.2, 0.5); kit.rod('iron', [-7.9, 3.1, 0.9], [-7.9, 3.9, 0.9], 0.07, 0.07, 8); kit.add('iron', new THREE.ConeGeometry(0.14, 0.14, 8).translate(-7.9, 3.95, 0.9));
  kit.rod('wood', [-9.3, 2.0, 0], [-8.3, 2.3, 0.5], 0.05, 0.04, 6); kit.box('wood', 0.16, 1.9, 0.12, -9.4, 1.1, 0);
  for (const x of [-8.6, 8.4]) for (const z of [-1.5, 1.5]) { kit.latheY('iron', [[0.12, 0], [0.12, 0.05], [0.07, 0.08], [0.07, 0.38], [0.11, 0.42], [0.11, 0.48], [0.001, 0.5]], 10, x, sh(x) + 0.06, z * (x > 0 ? 0.8 : 0.8)); }
  for (const x of [-5.5, -1.5, 2.5, 6]) for (const s of [-1, 1]) tyre(kit, x, 0.75, s * (w(x) + 0.16));
  kit.add('rope', new THREE.TorusGeometry(0.3, 0.06, 5, 16).rotateX(Math.PI / 2).translate(7.6, 1.5, 0.6)); kit.add('rope', new THREE.TorusGeometry(0.24, 0.06, 5, 16).rotateX(Math.PI / 2).translate(7.6, 1.6, 0.6));
  return finish(kit, { hull: 3, deck: 2, tarp: 2, hut: 2, hutRoof: 2, wood: 2 });
}

export function tugParts() {
  const kit = new Kit(), XS = [-6.5, -6.3, -5.6, -4.4, -2.5, 0, 2.5, 4.2, 5.4, 6.1, 6.5];
  const w = spline([[-6.5, 0.6], [-5.8, 1.5], [-4, 1.85], [0, 1.95], [3, 1.7], [5, 1.0], [6.5, 0.06]]), b = spline([[-6.5, 0.5], [-5.5, -0.5], [-3, -0.95], [3, -0.9], [5.5, -0.5], [6.5, 0.2]]), sh = spline([[-6.5, 1.25], [-4, 1.0], [0, 1.05], [4, 1.5], [6.5, 2.1]]);
  const half = (x) => { const W = w(x), B = b(x), S = sh(x), f = Math.max(0, x - 3) / 3.5; return [[0, B], [W * 0.45, B + 0.1], [W * 0.85, B + 0.4], [W, B + 0.95 - f * 0.2], [W + 0.02 + f * 0.1, S - 0.2], [W + 0.09 + f * 0.1, S - 0.18], [W + 0.09 + f * 0.1, S - 0.04], [W + 0.02 + f * 0.1, S], [W + f * 0.1, S + 0.32], [W - 0.07 + f * 0.1, S + 0.32], [W - 0.08, S + 0.02], [0, S + 0.08]]; };
  kit.skin(XS.map((x) => ring(x, half(x))), { key: 'hull', closed: true, capA: 'hull', crease: 30, mat: (i, jj) => { const n = 12, q = jj < n - 1 ? jj : 2 * (n - 1) - 1 - jj; return q >= 10 ? 'deck' : q >= 4 && q <= 6 ? 'rail' : q <= 1 ? 'boot' : 'hull'; } });
  // deckhouse with portholes, wheelhouse, funnel, ventilators, mast, towing bitts and hook, boat, buoys, fenders
  kit.box('white', 5.0, 1.5, 2.3, -0.6, 1.95, 0, 0.12); kit.box('deck', 5.3, 0.07, 2.6, -0.6, 2.74, 0);
  kit.mirror(() => { for (const x of [-2.4, -1.4, -0.4, 0.6]) { kit.add('brass', new THREE.TorusGeometry(0.13, 0.025, 5, 14).translate(x, 2.1, 1.16)); kit.add('dark', new THREE.CircleGeometry(0.12, 14).translate(x, 2.1, 1.158)); } kit.box('dark', 0.6, 1.2, 0.02, 1.4, 1.95, 1.155); kit.rod('brass', [-2.9, 2.5, 1.17], [1.0, 2.5, 1.17], 0.012, 0.012, 4);
    for (let i = 0; i < 7; i++) { const x = -3.0 + i * 0.85; kit.rod('white', [x, 2.77, 1.24], [x, 3.4, 1.24], 0.014, 0.014, 4, false); } kit.rod('white', [-3.0, 3.4, 1.24], [2.1, 3.4, 1.24], 0.016, 0.016, 4); kit.rod('white', [-3.0, 3.1, 1.24], [2.1, 3.1, 1.24], 0.012, 0.012, 4);
    kit.latheY('buff', [[0.14, 0], [0.14, 0.9], [0.2, 1.05], [0.26, 1.08]], 10, -2.5, 2.77, 0.75); kit.add('dark', new THREE.CircleGeometry(0.24, 10).rotateY(Math.PI / 2).translate(-2.42, 3.95, 0.75)); kit.add('buff', new THREE.SphereGeometry(0.26, 10, 6, 0, Math.PI).rotateY(-Math.PI / 2).translate(-2.42, 3.95, 0.75));
    kit.add('lifebuoy', new THREE.TorusGeometry(0.22, 0.06, 6, 14).translate(0.9, 3.2, 1.3));
    for (const x of [-4.5, -2, 0.5, 3]) tyre(kit, x, 0.75, w(x) + 0.2);
  });
  kit.box('white', 1.9, 1.6, 2.0, 1.2, 3.55, 0, 0.1); kit.box('deck', 2.3, 0.07, 2.4, 1.2, 4.38, 0, 0.02);
  for (const z of [-0.6, 0, 0.6]) kit.box('glass', 0.02, 0.6, 0.5, 2.16, 3.8, z); kit.mirror(() => { for (const x of [0.75, 1.5]) kit.box('glass', 0.55, 0.6, 0.02, x, 3.8, 1.01); });
  kit.at(-1.2, 2.77, 0, () => { kit.latheY('buff', [[0.5, 0], [0.47, 2.5]], 16); kit.latheY('funnelTop', [[0.475, 2.5], [0.46, 3.3], [0.4, 3.3], [0.4, 2.6]], 16); kit.latheY('funnelTop', [[0.52, 0.0], [0.52, 0.12], [0.5, 0.14]], 16); kit.rod('brass', [0.3, 2.2, 0], [0.34, 3.6, 0], 0.03, 0.03, 6); }, 0, 0, 0.09);
  kit.rod('wood', [2.2, 4.4, 0], [2.0, 8.2, 0], 0.07, 0.04, 7); kit.rod('wood', [1.4, 6.9, 0], [2.7, 7.1, 0], 0.03, 0.03, 5); kit.add('lamp', new THREE.SphereGeometry(0.09, 8, 6).translate(2.02, 8.25, 0)); for (const s of [-1, 1]) kit.rod('rope', [2.05, 7.6, 0], [0.6, 4.45, s * 1.1], 0.008, 0.008, 3, false); kit.rod('rope', [2.05, 7.9, 0], [6.3, 2.5, 0], 0.008, 0.008, 3, false);
  kit.mirror(() => kit.latheY('iron', [[0.16, 0], [0.16, 0.06], [0.1, 0.1], [0.1, 0.55], [0.15, 0.6], [0.15, 0.68], [0.001, 0.7]], 10, -3.9, 1.1, 0.42)); kit.rod('iron', [-3.9, 1.6, -0.5], [-3.9, 1.6, 0.5], 0.05, 0.05, 6);
  kit.add('iron', new THREE.TorusGeometry(1.5, 0.04, 5, 20, Math.PI).rotateY(Math.PI / 2).translate(-5.0, 1.35, 0)); kit.box('iron', 0.5, 0.4, 0.5, 5.2, 1.85, 0, 0.05); kit.rod('iron', [5.2, 2.05, 0], [5.2, 2.35, 0], 0.1, 0.1, 8);
  kit.box('white', 2.6, 0.5, 1.0, -2.2, 3.1, 0, 0.22); kit.box('tarp', 2.5, 0.08, 0.95, -2.2, 3.38, 0, 0.03);
  return finish(kit, { hull: 3, deck: 2, white: 3, tarp: 2 });
}

/** materials by part name; the planked and canvas parts use the scenery's own (scanned) materials M so that they match the quay */
export function boatMaterials(M = {}) {
  const s = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
  return {
    wood: M.planks || s({ color: 0x8a7458 }), woodD: M.planksDark || s({ color: 0x5b4632 }), mat: M.canvas || s({ color: 0x8a7b58 }), bamboo: s({ color: 0xa8935a, roughness: 0.6 }), rope: s({ color: 0x8a7a58, roughness: 1 }),
    hull: s({ color: 0x1d2024, roughness: 0.75, metalness: 0.2 }), boot: s({ color: 0x5a2a20, roughness: 0.9 }), rail: s({ color: 0x3a3d40, roughness: 0.7, metalness: 0.2 }), deck: M.woodFloor || s({ color: 0x7b705e }),
    tarp: M.canvas || s({ color: 0x565c48 }), hut: M.planks || s({ color: 0x6f745e }), hutRoof: s({ color: 0x3a3c3a, roughness: 0.9 }), dark: s({ color: 0x0c0e10, roughness: 0.4, metalness: 0.3 }), iron: s({ color: 0x1b1d1f, roughness: 0.65, metalness: 0.5 }), rubber: s({ color: 0x141414, roughness: 0.95 }),
    white: s({ color: 0xd9d6cc, roughness: 0.6 }), buff: s({ color: 0xb9955a, roughness: 0.6 }), funnelTop: s({ color: 0x141414, roughness: 0.7 }), brass: s({ color: 0xb08a3a, roughness: 0.3, metalness: 1 }), glass: s({ color: 0x10171c, roughness: 0.12, metalness: 0.7 }),
    lifebuoy: s({ color: 0xc8c2b4, roughness: 0.7 }), lamp: s({ color: 0xd8d2b8, roughness: 0.2, emissive: new THREE.Color(1, 0.85, 0.6), emissiveIntensity: 0 }),
  };
}
