// The traffic out in the stream, modelled: river junks under battened lug sails and three-island tramp steamers (the
// simple ones are a pinched box with flat rectangles for sails, and a pinched box with white boxes on it). Seen from the
// quay they are 60 to 350 m off, so the detail is in the shapes: sheer and counter, sails that fan and belly between
// their battens, sheets, derricks, boats in davits, a raked funnel. Local frame: +x towards the bow, y = 0 at the waterline.
import * as THREE from 'three';
import { Kit, ring, lerp, curve } from './build.js';
import { boxUV } from './facades.js';
import { applySet } from './pbr.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// one lug sail on the mast at x = mx: foot at y0, H high, W along the boom, turned `yaw` off the centre line
function lugSail(kit, mx, y0, H, W, yaw, nb, sheetTo) {
  const cu = Math.cos(yaw), su = Math.sin(yaw), NU = 6, rows = [];
  for (let r = 0; r <= 2 * nb; r++) {
    const v = r / (2 * nb), batten = r % 2 === 0, uMax = W * (0.84 + 0.12 * Math.sin(Math.PI * Math.min(1, v * 1.15))), tilt = 0.04 + 0.5 * v * v, row = [];
    for (let i = 0; i <= NU; i++) {
      const f = i / NU, u = lerp(-0.16 * W, uMax, f), off = (0.07 * W * (0.5 + 0.5 * Math.sin(Math.PI * v)) + (batten ? 0 : 0.045 * W)) * Math.sin(Math.PI * f);
      row.push(V(mx - u * cu + off * su, y0 + v * H + (u + 0.16 * W) * tilt, u * su + off * cu));
    }
    rows.push(row);
    if (batten) {      // the batten bends with the sail; boom and yard are stouter
      const a = row[0], m = row[NU / 2], b = row[NU], rr = r === 0 || r === 2 * nb ? 0.07 : 0.04;
      kit.rod('bamboo', [a.x, a.y, a.z], [m.x, m.y, m.z], rr, rr, 4, false); kit.rod('bamboo', [m.x, m.y, m.z], [b.x, b.y, b.z], rr, rr, 4, false);
      if (sheetTo && r > 0 && r < 2 * nb) kit.rod('rope', [b.x, b.y, b.z], sheetTo, 0.02, 0.02, 3, false);
    }
  }
  kit.skin(rows, { key: 'sail', crease: 70 });
}

/** a three-masted river junk about 17 m long; yaws = how far each sail (mizzen, main, fore) is sheeted out */
export function junkParts(yaws = [0.6, 0.6, 0.6]) {
  const kit = new Kit(), XS = [-8.5, -8.2, -7, -5, -2.5, 0.5, 3.5, 6, 7.6, 8.5];
  const w = curve([[-8.5, 1.5], [-7, 2.1], [-3, 2.3], [2, 2.25], [6, 1.7], [8.5, 0.75]]), b = curve([[-8.5, 0.7], [-7, -0.3], [-3, -0.55], [3, -0.55], [7, -0.1], [8.5, 0.9]]), s = curve([[-8.5, 3.5], [-6, 3.0], [-3.5, 2.0], [3, 1.9], [6.5, 2.4], [8.5, 3.2]]);
  const half = (x) => { const W = w(x), B = b(x), S = s(x); return [[0, B], [W * 0.5, B + 0.08], [W * 0.9, B + 0.45], [W, Math.min(B + 1.0, S - 0.4)], [W + 0.03, S - 0.25], [W + 0.1, S - 0.22], [W + 0.1, S - 0.08], [W + 0.03, S], [W, S + 0.3], [W - 0.08, S + 0.3], [W - 0.1, S + 0.02], [0, S + 0.06]]; };
  kit.skin(XS.map((x) => ring(x, half(x))), { key: 'woodD', closed: true, capA: 'woodD', capB: 'woodD', crease: 30, mat: (i, jj) => { const n = 12, q = jj < n - 1 ? jj : 2 * (n - 1) - 1 - jj; return q >= 10 ? 'deck' : q >= 4 && q <= 6 ? 'wood' : 'woodD'; } });
  // poop house under a mat roof, a rudder hung outboard, a windlass forward
  kit.box('wood', 3.0, 1.3, 3.2, -6.4, 3.75, 0); kit.add('mat', new THREE.CylinderGeometry(1.72, 1.72, 3.3, 10, 1, false, -Math.PI / 2, Math.PI).rotateZ(Math.PI / 2).scale(1, 0.42, 1).translate(-6.4, 4.4, 0));
  kit.mirror(() => { for (const x of [-7.2, -6.4, -5.6]) kit.box('dark', 0.5, 0.45, 0.02, x, 3.85, 1.605); });
  kit.box('woodD', 1.7, 2.9, 0.12, -9.2, 0.75, 0); kit.rod('woodD', [-8.55, 0.4, 0], [-8.7, 4.6, 0], 0.1, 0.08, 6); kit.rod('wood', [-8.7, 4.5, 0], [-6.9, 4.9, 0], 0.05, 0.04, 5);
  kit.rod('woodD', [6.6, 2.75, -0.9], [6.6, 2.75, 0.9], 0.14, 0.14, 8); for (const z of [-1.0, 1.0]) kit.box('woodD', 0.3, 0.7, 0.12, 6.6, 2.7, z);
  kit.box('tarp', 3.2, 0.5, 2.6, 2.6, 2.2, 0, 0.12);                                                                   // cargo under a cover amidships
  // masts and sails: mizzen, main, fore
  [[-4.4, 10.5, 5.5, 5.4, 4.2, 0.11], [0.6, 14, 3.4, 10.2, 6.4, 0.14], [5.2, 9, 3.6, 5.4, 3.8, 0.1]].forEach(([mx, mh, y0, H, sw, mr], k) => {      // the mizzen is set above the poop house
    kit.rod('woodD', [mx, 1.7, 0], [mx + (k === 2 ? 0.5 : 0), 1.6 + mh, 0], mr * 1.3, mr * 0.6, 8);
    lugSail(kit, mx + (k === 2 ? 0.25 : 0), y0, H, sw, yaws[k], k === 1 ? 6 : 4, [mx - sw * 0.9, s(mx - sw * 0.9) + 0.3, 0.4]);
  });
  const G = kit.build();
  for (const k of ['woodD', 'wood', 'deck']) if (G[k]) boxUV(G[k], 2); boxUV(G.sail, 1); if (G.mat) boxUV(G.mat, 1.5); if (G.tarp) boxUV(G.tarp, 1.5);
  return G;
}

/** a tramp steamer l metres long (70 to 105): raised forecastle, bridge island and poop, two well decks with hatches and derricks */
export function freighterParts(l) {
  const kit = new Kit(), hb = l * 0.065, X = (f) => f * l;
  const w = curve([[-0.5, 0.5], [-0.47, 0.72], [-0.4, 0.93], [-0.25, 1], [0.2, 1], [0.34, 0.86], [0.43, 0.5], [0.48, 0.18], [0.5, 0.03]]), b = curve([[-0.5, 3.6], [-0.47, 1.2], [-0.42, -1.4], [0.47, -1.4], [0.5, -0.6]]);
  const sheer = (f) => (f <= -0.38 ? 7.5 : f < -0.14 ? 5.2 : f <= 0.06 ? 7.5 : f < 0.35 ? 5.2 : 7.5 + ((f - 0.35) / 0.15) * 1.0);
  const half = (f) => { const W = hb * w(f), B = b(f), S = sheer(f), fl = Math.max(0, f - 0.3) * hb * 0.9, y1 = Math.max(B + 0.2, 1.0); return [[0, B], [W * 0.6, B], [W * 0.95, B + Math.min(0.5, (y1 - B) * 0.5)], [W, y1], [W + fl * 0.4, y1 + 0.3], [W + fl, S], [W + fl, S + 0.95], [W + fl - 0.14, S + 0.95], [W + fl - 0.16, S + 0.02], [0, S + 0.14]]; };
  const FS = [-0.5, -0.47, -0.42, -0.381, -0.379, -0.25, -0.141, -0.139, -0.04, 0.059, 0.061, 0.2, 0.349, 0.351, 0.43, 0.48, 0.5];
  kit.skin(FS.map((f) => ring(X(f), half(f))), { key: 'hull', closed: true, capA: 'hull', capB: 'hull', crease: 28, mat: (i, jj) => { const n = 10, q = jj < n - 1 ? jj : 2 * (n - 1) - 1 - jj; return q >= 8 ? 'deck' : q <= 2 && i >= 2 ? 'boot' : 'hull'; } });
  // bridge island: accommodation, wheelhouse with a band of windows and open wings, boat deck, raked funnel, ventilators, boats in davits
  const D = 7.64, cx = X(-0.04), hw = hb * 0.82;
  kit.box('white', l * 0.15, 2.5, 2 * hw, cx, D + 1.25, 0, 0.15); kit.box('deck', l * 0.17, 0.12, 2 * hb + 0.6, cx, D + 2.56, 0);
  kit.box('white', l * 0.055, 2.3, 2 * hw * 0.62, cx + l * 0.045, D + 3.77, 0, 0.12); kit.box('dark', l * 0.056, 0.75, 2 * hw * 0.62 + 0.04, cx + l * 0.045 + 0.02, D + 4.15, 0); kit.box('white', l * 0.06, 0.12, 2 * hb + 1.2, cx + l * 0.045, D + 4.98, 0);
  for (const sz of [-1, 1]) for (let k = 0; k < 4; k++) kit.box('white', 0.12, 0.75, 0.12, cx + l * 0.045 + (k - 1.5) * l * 0.0135, D + 4.15, sz * (hw * 0.62 + 0.03));      // window pillars
  kit.at(cx - l * 0.03, D + 2.6, 0, () => {
    kit.latheY('buff', [[1.62, 0], [1.56, 6.0]], 16); kit.latheY('funnelTop', [[1.57, 6.0], [1.53, 7.7], [1.2, 7.7]], 16); kit.latheY('funnelTop', [[1.64, 0], [1.75, 0.25], [1.64, 0.5]], 16);
    kit.rod('funnelTop', [1.2, 4, 0], [1.2, 8.3, 0], 0.09, 0.09, 5);                                                   // steam pipe
  }, 0, 0, 0.09);
  kit.mirror(() => {
    for (const fx of [-0.05, 0.0]) { const x = cx + l * fx; kit.latheY('buff', [[0.3, 0], [0.3, 1.7], [0.42, 2.0], [0.55, 2.1]], 8, x, D + 2.6, hw * 0.55); kit.add('buff', new THREE.SphereGeometry(0.56, 8, 5, 0, Math.PI).rotateY(-Math.PI / 2).translate(x + 0.1, D + 4.7, hw * 0.55)); }
    for (const fx of [-0.085, -0.02]) { const x = cx + l * fx;      // a boat on chocks under its davits
      kit.add('white', new THREE.SphereGeometry(1, 10, 6).scale(3.0, 0.75, 1.0).translate(x, D + 3.5, hb - 0.4)); kit.box('tarp', 5.4, 0.1, 1.7, x, D + 4.05, hb - 0.4);
      for (const dx of [-2.2, 2.2]) kit.tube('white', [[x + dx, D + 2.6, hb + 0.1], [x + dx, D + 4.6, hb + 0.15], [x + dx, D + 5.2, hb - 0.2], [x + dx, D + 4.9, hb - 0.6]], 0.07, 5);
    }
    // ports along the island and the house
    for (let k = 0; k < 9; k++) kit.add('dark', new THREE.CircleGeometry(0.2, 8).translate(X(-0.125) + k * l * 0.02, 6.3, hb + 0.012));
    for (let k = 0; k < 6; k++) kit.add('dark', new THREE.CircleGeometry(0.2, 8).translate(cx - l * 0.06 + k * l * 0.024, D + 1.5, hw + 0.012));
  });
  // well decks: hatches under tarpaulins, a mast with a crosstree and two derricks each, stays
  for (const [fm, fa, fb] of [[0.2, 0.1, 0.29], [-0.27, -0.33, -0.2]]) {
    const mx = X(fm), base = 5.34;
    for (const fh of [fa, fb]) { kit.box('rail', l * 0.062, 0.9, hb * 1.05, X(fh), base + 0.45, 0); kit.box('tarp', l * 0.064, 0.22, hb * 1.09, X(fh), base + 1.0, 0, 0.08); }
    kit.rod('buff', [mx, base, 0], [mx, base + 13, 0], 0.3, 0.2, 10); kit.rod('buff', [mx, base + 13, 0], [mx, base + 18.5, 0], 0.13, 0.07, 6);
    kit.box('buff', 0.3, 0.2, 5.2, mx, base + 12.6, 0); kit.box('buff', 1.2, 1.5, 1.2, mx, base + 0.75, 0);          // crosstree, mast house
    for (const [fh, sgn] of [[fa, -1], [fb, 1]]) { const hx = X(fh); kit.rod('buff', [mx + sgn * 0.5, base + 1.7, 0], [hx + sgn * l * 0.015, base + 9.5, 0], 0.16, 0.1, 6); kit.rod('rope', [mx, base + 12.6, 0], [hx + sgn * l * 0.015, base + 9.5, 0], 0.03, 0.03, 3, false); kit.rod('rope', [hx + sgn * l * 0.015, base + 9.5, 0], [hx, base + 1.2, 0], 0.025, 0.025, 3, false); }
    for (const sz of [-1, 1]) for (const dx of [-1.6, 0, 1.6]) kit.rod('rope', [mx, base + 12.6, sz * 0.4], [mx + dx, 5.25 + 0.95, sz * (hb * w(fm) - 0.1)], 0.03, 0.03, 3, false);      // shrouds
  }
  kit.rod('rope', [X(0.2), 23.8, 0], [X(0.49), 9.6, 0], 0.03, 0.03, 3, false); kit.rod('rope', [X(0.2), 23.8, 0], [X(-0.27), 23.8, 0], 0.025, 0.025, 3, false); kit.rod('rope', [X(-0.27), 23.8, 0], [X(-0.49), 9.0, 0], 0.03, 0.03, 3, false);
  // forecastle windlass, poop house, ensign staff
  kit.box('rail', 2.2, 1.0, 3.2, X(0.42), 8.2, 0, 0.2);
  kit.box('white', l * 0.07, 2.2, hb * 1.1, X(-0.44), 8.75, 0, 0.15); kit.box('deck', l * 0.08, 0.1, hb * 1.3, X(-0.44), 9.9, 0); kit.rod('buff', [X(-0.495), 7.6, 0], [X(-0.505), 11.2, 0], 0.06, 0.04, 5);
  const G = kit.build();
  for (const k of ['hull', 'boot', 'white', 'deck']) if (G[k]) boxUV(G[k], 3); if (G.tarp) boxUV(G.tarp, 1.5);
  return G;
}

/** the junk's sail cloth: tanned canvas, lit from both sides */
export function sailMaterial(aniso = 8) {
  const m = new THREE.MeshStandardMaterial({ color: 0x8c5236, roughness: 1, side: THREE.DoubleSide }); applySet(m, 1, ['linen', 0.9, 0xa5623f, { ns: 0.9 }], aniso);
  return m;
}
