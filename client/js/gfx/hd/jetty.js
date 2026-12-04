// The three pontoon jetties of the Bund (and the two tram stops, which are the same shelter). The generator gives each
// jetty a steel float with a plank deck, a stepped gangway between bare stanchions, and a waiting shelter that is a tin
// sheet on four poles with a solid block for a bench. This adds what makes them read as built things:
//   gangway   a handrail and a knee rail through the stanchions, a cap on each
//   float     a timber rubbing strake round the hull, old tyres hung over the side as fenders, a low kerb round the deck
//   shelter   wall plates, rafters, braces and a fascia under the tin, and a slatted bench with a back in place of the block
// Nothing here collides: the kerb is low enough to step over, the bench block keeps its collider.
import * as THREE from 'three';
import { Kit } from './build.js';
import { boxUV } from './facades.js';

const eq = (a, b) => Math.abs(a - b) < 0.006, T = 'planksDark', IRON = 'metalDark';

/** a low timber kerb on blocks from a to b (either along x or along z) */
function kerb(kit, x0, z0, x1, z1, y) {
  const len = Math.hypot(x1 - x0, z1 - z0), ax = Math.abs(x1 - x0) > Math.abs(z1 - z0), n = Math.max(2, Math.round(len / 1.5) + 1);
  kit.box(T, ax ? len : 0.1, 0.09, ax ? 0.1 : len, (x0 + x1) / 2, y + 0.085, (z0 + z1) / 2, 0.012);
  for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; kit.box(T, ax ? 0.16 : 0.12, 0.06, ax ? 0.12 : 0.16, x0 + (x1 - x0) * t, y + 0.025, z0 + (z1 - z0) * t); }
}

/** an old tyre hung flat against the hull on two ropes made fast to the kerb; local +z points away from the hull */
function fender(kit, deck) {
  kit.add('rubber', new THREE.TorusGeometry(0.25, 0.092, 8, 18).translate(0, 0, 0.1));
  for (const s of [-1, 1]) kit.tube('rope', [[s * 0.16, 0.2, 0.1], [s * 0.13, deck - 0.02, 0.03], [s * 0.12, deck + 0.03, -0.06], [s * 0.12, deck + 0.085, -0.19]], 0.011, 5);
}

/** → { skip, geo: { material: [geometry] } } for the pontoons and tram stops of the Bund, or null */
export function hdJetty(world, texSize) {
  if (!world.bund) return null;
  const P = world.pieces, kit = new Kit(), skip = new Set();
  // ---- gangways: stanchions in rows (same x), rails through them
  const rows = new Map();
  for (const p of P) if (p.k === 'pole' && p.m === IRON && eq(p.r, 0.04) && eq(p.h, 1.25)) { const k = p.x.toFixed(2); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(p); }
  for (const row of rows.values()) {
    row.sort((a, b) => a.z - b.z);
    for (let i = 0; i < row.length; i++) {
      const a = row[i], b = row[i + 1], ta = a.y + a.h;
      kit.add(IRON, new THREE.SphereGeometry(0.052, 10, 8).translate(a.x, ta + 0.02, a.z));
      kit.rod(IRON, [a.x, a.y + 0.18, a.z], [a.x, a.y + 0.2, a.z], 0.075, 0.075, 8);                    // foot flange on the tread
      if (!b || b.z - a.z > 4) continue;
      const tb = b.y + b.h;
      kit.rod(IRON, [a.x, ta - 0.03, a.z], [b.x, tb - 0.03, b.z], 0.026, 0.026, 8, false);
      kit.rod(IRON, [a.x, ta - 0.52, a.z], [b.x, tb - 0.52, b.z], 0.019, 0.019, 6, false);
    }
  }
  // ---- floats
  let n = 0;
  for (const p of P) {
    if (!(p.k === 'box' && p.m === IRON && eq(p.sx, 16) && eq(p.sz, 6))) continue;
    n++;
    const hull = p.y + p.sy / 2, deck = hull + 0.12, x0 = p.x - 8, x1 = p.x + 8, z0 = p.z - 3, z1 = p.z + 3, ys = hull - 0.09;
    for (const z of [z0 - 0.03, z1 + 0.03]) kit.box(T, 16.16, 0.14, 0.1, p.x, ys, z);
    for (const x of [x0 - 0.03, x1 + 0.03]) kit.box(T, 0.1, 0.14, 5.96, x, ys, p.z);
    for (const x of [x0 + 0.1, x1 - 0.1]) kerb(kit, x, z0 + 0.6, x, z1 - 0.6, deck);
    for (const s of [-1, 1]) { kerb(kit, p.x + s * 1.7, z1 - 0.1, p.x + s * 7.4, z1 - 0.1, deck); kerb(kit, p.x + s * 2.0, z0 + 0.1, p.x + s * 7.4, z0 + 0.1, deck); }
    for (const dx of [-6.2, -3.4, 3.4, 6.2]) kit.at(p.x + dx, hull - 0.34, z1 + 0.08, () => fender(kit, deck - (hull - 0.34)));
    for (const s of [-1, 1]) for (const dz of [-1.4, 1.3]) kit.at(p.x + s * 8.08, hull - 0.34, p.z + dz, () => fender(kit, deck - (hull - 0.34)), (s * Math.PI) / 2);
  }
  // ---- shelters (on the floats, and the two tram stops of the promenade): found by their tin roof and the posts under it
  let sh = 0;
  for (const r of P) {
    if (!(r.k === 'box' && r.m === 'metal' && eq(r.sy, 0.08) && !r.yaw && !r.tilt)) continue;
    const under = (q, m = 0) => Math.abs(q.x - r.x) < r.sx / 2 + m && Math.abs(q.z - r.z) < r.sz / 2 + m;
    const posts = P.filter((q) => q.k === 'pole' && eq(q.r, 0.05) && under(q) && Math.abs(q.y + q.h - (r.y - r.sy / 2)) < 0.02);
    if (posts.length !== 4) continue;
    sh++;
    const rb = r.y - r.sy / 2, px = Math.max(...posts.map((q) => Math.abs(q.x - r.x))), zs = [...new Set(posts.map((q) => +q.z.toFixed(2)))], nr = Math.max(2, Math.round((2 * px) / 1.3));
    for (const z of zs) kit.box(T, 2 * px + 0.3, 0.11, 0.13, r.x, rb - 0.045, z);                                              // wall plates over the posts
    for (let k = 0; k <= nr; k++) kit.box(T, 0.06, 0.08, r.sz - 0.04, r.x - px + (2 * px * k) / nr, rb - 0.03, r.z);       // rafters
    for (const q of posts) { const s = Math.sign(r.x - q.x); kit.rod(IRON, [q.x, rb - 0.52, q.z], [q.x + s * 0.44, rb - 0.1, q.z], 0.02, 0.02, 6); }
    for (const s of [-1, 1]) { kit.box(T, r.sx + 0.06, 0.15, 0.03, r.x, rb + 0.03, r.z + s * (r.sz / 2 + 0.01)); kit.box(T, 0.03, 0.15, r.sz - 0.01, r.x + s * (r.sx / 2 + 0.01), rb + 0.03, r.z); }      // fascia, lapping 5 mm over the edge of the tin
    const bench = P.find((q) => q.k === 'box' && q.m === 'planks' && eq(q.sy, 0.45) && eq(q.sz, 0.5) && !q.yaw && under(q)), back = P.find((q) => q.k === 'box' && q.m === T && eq(q.sz, 0.15) && under(q));
    if (!bench) continue;
    skip.add(bench);
    const y0 = bench.y - bench.sy / 2, bz = bench.z, L = bench.sx, W = 'planks', b = back && back.z < bz ? -1 : 1, nf = Math.max(2, Math.round(L / 1.15) + 1);
    for (const dz of [-0.17, 0, 0.17]) kit.box(W, L, 0.035, 0.14, bench.x, y0 + 0.4325, bz + dz, 0.008);
    for (let k = 0; k < nf; k++) {
      const x = bench.x - L / 2 + 0.12 + ((L - 0.24) * k) / (nf - 1);
      kit.box(W, 0.05, 0.42, 0.05, x, y0 + 0.21, bz - b * 0.2); kit.box(W, 0.05, 0.99, 0.05, x, y0 + 0.495, bz + b * 0.215);
      kit.box(W, 0.04, 0.05, 0.38, x, y0 + 0.393, bz + b * 0.005); kit.box(W, 0.035, 0.04, 0.38, x, y0 + 0.12, bz + b * 0.005);
    }
    for (const dy of [0.7, 0.9]) kit.box(W, L, 0.11, 0.028, bench.x, y0 + dy, bz + b * 0.18, 0.006);
  }
  if (!n && !rows.size && !sh) return null;
  const built = kit.build(), geo = {};
  for (const key in built) geo[key] = [boxUV(built[key], (texSize && texSize[key]) || 2)];
  return { skip, geo };
}
