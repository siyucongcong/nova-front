// The stone of the Bund, carved. The world generator lays the big fronts out of plain boxes, drums and half-spheres
// (that is also what one collides with, and stays as it is); this dresses them the way the real buildings are dressed:
//   columns   Greek Doric (the Customs House porch), Ionic with scrolled capitals on Attic bases (the bank's giant order,
//             its banking hall, the club's loggia), plain Tuscan for the small porch posts — fluted, with entasis
//   cornices  every cornice run right round a block becomes a moulded section: fascia, dentil course, ovolo, corona, cyma
//   domes     ribbed, on a moulded springing ring, the drums with paired pilasters and their own entablature
//   roofs     balustraded parapets along the fronts; batten seams, hip rolls and a ball finial on the copper pyramids
//   and the pieces only these buildings have: the bank's three arched doorways with fanlights and keystones, the
//   triglyph frieze and raking cornice of the Customs House porch, the clock surrounds and belfry of its tower,
//   the buttress fins of the tower block.
// Everything here is drawn only: nothing collides, and the shapes it stands on are untouched.
import * as THREE from 'three';
import { Kit, lerp } from './build.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), TAU = Math.PI * 2;

/** world-scale texture coordinates: each triangle is mapped flat along the axis it faces most (ts = metres per tile) */
export function boxUV(g, ts) {
  const p = g.attributes.position.array, uv = g.attributes.uv.array;
  for (let t = 0, u = 0; t < p.length; t += 9, u += 6) {
    const ax = p[t + 3] - p[t], ay = p[t + 4] - p[t + 1], az = p[t + 5] - p[t + 2], bx = p[t + 6] - p[t], by = p[t + 7] - p[t + 1], bz = p[t + 8] - p[t + 2];
    const nx = Math.abs(ay * bz - az * by), ny = Math.abs(az * bx - ax * bz), nz = Math.abs(ax * by - ay * bx);
    for (let k = 0; k < 3; k++) { const x = p[t + k * 3], y = p[t + k * 3 + 1], z = p[t + k * 3 + 2]; if (ny >= nx && ny >= nz) { uv[u + k * 2] = x / ts; uv[u + k * 2 + 1] = z / ts; } else if (nx >= nz) { uv[u + k * 2] = z / ts; uv[u + k * 2 + 1] = y / ts; } else { uv[u + k * 2] = x / ts; uv[u + k * 2 + 1] = y / ts; } }
  }
  return g;
}

// ------------------------------------------------------------------------------------------------ columns
/** a column standing on y = 0, h high, r at the foot and r2 under the capital; the capital's scrolls face ±z */
function column(kit, key, r, r2, h, order) {
  const flutes = order === 'ionic' ? 24 : order === 'doric' ? 20 : 0, per = order === 'ionic' ? 5 : 4;
  const baseH = order === 'ionic' ? 0.64 * r : order === 'tuscan' ? 0.5 * r : 0, capH = order === 'ionic' ? 0.9 * r : order === 'doric' ? 0.95 * r : 0.62 * r;
  const y0 = baseH, y1 = h - capH, R = (t) => r - (r - r2) * Math.pow(t, 1.8), n = flutes ? flutes * per : 18, rows = [];
  for (const t of [0, 0.035, 0.2, 0.4, 0.6, 0.8, 0.965, 1]) {
    const y = lerp(y0, y1, t), rr = R(t), row = [], run = order === 'ionic' ? Math.min(1, Math.min(t, 1 - t) / 0.035) : 1, depth = rr * (order === 'ionic' ? 0.09 : 0.055) * run;
    for (let k = 0; k < n; k++) {
      let d = 0, a = (k / n) * TAU;
      if (flutes) { const f = k % per, fl = Math.floor(k / per); if (order === 'doric') { a = ((fl + f / 4) / flutes) * TAU; d = depth * Math.sin((Math.PI * f) / 4); } else { a = ((fl + [0, 0.2, 0.4, 0.6, 0.8][f]) / flutes) * TAU; d = depth * [0, 0, 0.85, 1, 0.85][f]; } }
      row.push(V(Math.cos(a) * (rr - d), y, Math.sin(a) * (rr - d)));
    }
    rows.push(row);
  }
  kit.skin(rows, { key, closed: true, crease: order === 'doric' ? 24 : 32 });
  const seg = r > 0.4 ? 28 : 18;
  if (order === 'doric') {
    kit.latheY(key, [[r2, y1 - 0.02 * r], [r2 * 1.04, y1], [r2 * 1.04, y1 + 0.04 * r], [r2, y1 + 0.06 * r], [r2, y1 + 0.1 * r], [r2 * 1.04, y1 + 0.12 * r], [r2 * 1.04, y1 + 0.16 * r], [r2 * 1.0, y1 + 0.18 * r], [r2 * 1.04, y1 + 0.26 * r], [r2 * 1.2, y1 + 0.42 * r], [r2 * 1.34, y1 + 0.55 * r], [r2 * 1.4, y1 + 0.62 * r], [r2 * 1.4, y1 + 0.65 * r]], seg);
    kit.box(key, r2 * 2.95, capH - 0.65 * r, r2 * 2.95, 0, h - (capH - 0.65 * r) / 2, 0);
  } else if (order === 'tuscan') {
    kit.latheY(key, [[r * 1.42, 0], [r * 1.42, 0.2 * r], [r * 1.3, 0.24 * r], [r * 1.3, 0.34 * r], [r * 1.12, 0.44 * r], [r, 0.5 * r]], seg);
    kit.latheY(key, [[r2, y1], [r2 * 1.06, y1 + 0.04 * r], [r2 * 1.06, y1 + 0.1 * r], [r2, y1 + 0.14 * r], [r2 * 1.1, y1 + 0.26 * r], [r2 * 1.32, y1 + 0.4 * r], [r2 * 1.32, y1 + 0.44 * r]], seg);
    kit.box(key, r2 * 2.8, capH - 0.44 * r, r2 * 2.8, 0, h - (capH - 0.44 * r) / 2, 0);
  } else {
    // Attic base on a plinth: torus, scotia, torus
    kit.box(key, r * 2.9, 0.2 * r, r * 2.9, 0, 0.1 * r, 0);
    kit.latheY(key, [[r * 1.36, 0.2 * r], [r * 1.43, 0.24 * r], [r * 1.45, 0.3 * r], [r * 1.4, 0.36 * r], [r * 1.26, 0.39 * r], [r * 1.2, 0.43 * r], [r * 1.2, 0.47 * r], [r * 1.27, 0.5 * r], [r * 1.29, 0.54 * r], [r * 1.25, 0.58 * r], [r * 1.06, 0.6 * r], [r * 1.06, 0.64 * r], [r, 0.66 * r]], seg);
    // capital: egg-moulded echinus, the cushion with a scroll at each end, a thin moulded abacus
    kit.latheY(key, [[r2, y1 - 0.02 * r], [r2 * 1.05, y1], [r2 * 1.05, y1 + 0.05 * r], [r2, y1 + 0.07 * r], [r2 * 1.08, y1 + 0.14 * r], [r2 * 1.24, y1 + 0.3 * r], [r2 * 1.24, y1 + 0.34 * r]], seg);
    const vx = r2 * 1.4, rv = 0.4 * r, vy = y1 + 0.74 * r - rv, len = r2 * 2.3;
    kit.box(key, vx * 2, 0.4 * r, len * 0.96, 0, y1 + 0.54 * r, 0);
    for (const sx of [-1, 1]) {
      kit.latheZ(key, [[0.001, -len / 2], [rv, -len / 2], [rv, -len * 0.38], [rv * 0.8, -len * 0.2], [rv * 0.8, -len * 0.06], [rv * 0.9, -len * 0.04], [rv * 0.9, len * 0.04], [rv * 0.8, len * 0.06], [rv * 0.8, len * 0.2], [rv, len * 0.38], [rv, len / 2], [0.001, len / 2]], 18, sx * vx, vy, 0);      // the bolster: waisted, with a belt
      for (const sz of [-1, 1]) {
        // the scroll: a raised ribbon winding in to the eye
        const P = [], N = [], U = [], z = sz * (len / 2 + 0.012 * r), turns = 2.1, m = 34, at = (k, off) => { const s = k / m, a = Math.PI / 2 - sx * s * turns * TAU, rad = rv * (0.97 - 0.74 * s) + off; return [sx * vx + Math.cos(a) * rad, vy + Math.sin(a) * rad]; };
        for (let k = 0; k < m; k++) { const w = rv * 0.085 * (1 - 0.4 * (k / m)), a0 = at(k, -w), a1 = at(k, w), b0 = at(k + 1, -w), b1 = at(k + 1, w), q = sx * sz > 0 ? [a0, b1, a1, a0, b0, b1] : [a0, a1, b1, a0, b1, b0]; for (const c of q) { P.push(c[0], c[1], z); N.push(0, 0, sz); U.push(0, 0); } }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); kit.add(key, g);
        kit.add(key, new THREE.CircleGeometry(rv * 0.2, 10).rotateY(sz > 0 ? 0 : Math.PI).translate(sx * vx, vy, z));
      }
    }
    kit.box(key, r2 * 2.75, 0.16 * r, r2 * 2.75, 0, h - 0.08 * r, 0);
  }
}

// ------------------------------------------------------------------------------------------------ mouldings
// cornice section, as fractions of [projection, height] from the wall face at the underside of the corona
const CORNICE = [[0, -0.95], [0.1, -0.95], [0.1, -0.66], [0.2, -0.62], [0.2, -0.3], [0.3, -0.26], [0.42, -0.1], [0.46, 0], [0.9, 0], [0.9, 0.42], [0.93, 0.5], [0.94, 0.66], [1, 0.86], [1, 1], [0, 1]];
const STRING = [[0, -0.5], [0.3, -0.42], [0.5, -0.1], [0.56, 0], [0.92, 0], [0.92, 0.5], [1, 0.8], [1, 1], [0, 1]];
/** a moulded band right round the rectangle x0..x1, z0..z1 (the wall faces), mitred at the corners */
function ringMould(kit, key, x0, x1, z0, z1, y, h, p, prof = CORNICE) {
  const corners = [[x0, z1, -1, 1], [x1, z1, 1, 1], [x1, z0, 1, -1], [x0, z0, -1, -1]];
  kit.skin(prof.map(([o, u]) => corners.map(([x, z, sx, sz]) => V(x + sx * o * p, y + u * h, z + sz * o * p))), { key, closed: true, flip: true, crease: 30 });
}
function dentils(kit, key, x0, x1, z0, z1, y, h, p) {
  const pitch = Math.max(0.24, 0.42 * h), w = pitch * 0.5, d = Math.min(0.15 * p, 0.14), ya = y - 0.6 * h, yb = y - 0.32 * h, o = 0.2 * p + d / 2;
  for (const [a, b, fixed, s, ax] of [[x0, x1, z1, 1, 'x'], [x0, x1, z0, -1, 'x'], [z0, z1, x0, -1, 'z'], [z0, z1, x1, 1, 'z']]) {
    const n = Math.max(1, Math.round((b - a) / pitch)), st = (b - a) / n;
    for (let i = 0; i < n; i++) { const c = a + st * (i + 0.5); if (ax === 'x') kit.box(key, w, yb - ya, d, c, (ya + yb) / 2, fixed + s * o); else kit.box(key, d, yb - ya, w, fixed + s * o, (ya + yb) / 2, c); }
  }
}
// turned baluster, 0.72 high, standing on y = 0
const BALUSTER = [[0.085, 0], [0.085, 0.05], [0.05, 0.1], [0.11, 0.24], [0.1, 0.36], [0.05, 0.56], [0.08, 0.66], [0.085, 0.72]];
/** a balustrade from x = a to b at depth z, facing +z, standing on y */
function balustrade(kit, key, a, b, z, y) {
  const bays = Math.max(1, Math.round((b - a) / 3.2)), st = (b - a) / bays;
  kit.box(key, b - a + 0.5, 0.14, 0.42, (a + b) / 2, y + 0.07, z); kit.box(key, b - a + 0.56, 0.06, 0.48, (a + b) / 2, y + 0.89, z); kit.box(key, b - a + 0.5, 0.11, 0.4, (a + b) / 2, y + 0.975, z);
  for (let i = 0; i <= bays; i++) { const x = a + st * i; kit.box(key, 0.52, 0.76, 0.46, x, y + 0.5, z); kit.box(key, 0.62, 0.1, 0.56, x, y + 1.08, z); }
  for (let i = 0; i < bays; i++) { const n = Math.max(1, Math.floor((st - 0.6) / 0.3)), s2 = (st - 0.52) / n; for (let k = 0; k < n; k++) kit.latheY(key, BALUSTER, 6, a + st * i + 0.26 + s2 * (k + 0.5), y + 0.14, z); }
}

// ------------------------------------------------------------------------------------------------ the lot
/**
 * @returns { skip: Set of world pieces that must not be drawn plain, geo: { material name: [BufferGeometry in world space] } }
 */
export function hdFacades(world, gfx, texSize) {
  if (!gfx || gfx.qualityName === 'low' || !world.bund) return null;
  const skip = new Set(), kit = new Kit(), YV = world.buildings[0] ? world.buildings[0].y0 : 1.2, FL = YV + 0.2;
  const eq = (a, b) => Math.abs(a - b) < 2e-3;

  // ---- columns and drums
  for (const p of world.pieces) {
    if (p.k !== 'cyl' || p.tilt || !['granite', 'stoneTrim', 'stucco', 'marble'].includes(p.m)) continue;
    const r2 = p.r2 ?? p.r;
    if (p.h / p.r > 5) {
      const order = p.r < 0.25 ? 'tuscan' : p.m === 'granite' && p.h / p.r < 12 ? 'doric' : 'ionic', key = p.m === 'marble' ? 'marble' : 'stoneTrim';
      skip.add(p); kit.at(p.x, p.y, p.z, () => column(kit, key, p.r, r2, p.h, order));
    } else if (p.r >= 1) {
      // a drum under a dome: base course, entablature, and pilasters in pairs if it is a big one
      kit.at(p.x, p.y, p.z, () => {
        const r = p.r, h = p.h, s = Math.min(1, r / 3);
        kit.latheY('stoneTrim', [[r, 0], [r + 0.16 * s, 0], [r + 0.16 * s, 0.26 * s], [r + 0.06 * s, 0.42 * s], [r, 0.44 * s]], 40);
        kit.latheY('stoneTrim', [[r, h - 0.62 * s], [r + 0.07 * s, h - 0.6 * s], [r + 0.07 * s, h - 0.42 * s], [r + 0.14 * s, h - 0.38 * s], [r + 0.3 * s, h - 0.16 * s], [r + 0.42 * s, h - 0.14 * s], [r + 0.42 * s, h + 0.04], [r + 0.46 * s, h + 0.1], [r, h + 0.1]], 40);
        if (r > 3) for (let k = 0; k < 8; k++) for (const da of [-0.2, 0.2]) { const a = (k + 0.5) * (TAU / 8) + da; kit.at(Math.sin(a) * (r + 0.02), 0.44, Math.cos(a) * (r + 0.02), () => { kit.box('stoneTrim', 0.56, h - 1.06, 0.2, 0, (h - 1.06) / 2, 0); kit.box('stoneTrim', 0.7, 0.16, 0.3, 0, 0.08, 0); kit.box('stoneTrim', 0.7, 0.2, 0.3, 0, h - 1.16, 0); }, a); }
      });
    }
  }

  // ---- cornices: find the four boxes of each run round a block and replace them with one moulded ring
  const rings = [], byLevel = new Map();
  for (const p of world.pieces) if (p.k === 'box' && p.m === 'stoneTrim' && !p.yaw && !p.tilt && p.sy >= 0.3 && p.sy <= 1.0) { const k = `${p.y.toFixed(3)}|${p.sy.toFixed(3)}`; (byLevel.get(k) || byLevel.set(k, []).get(k)).push(p); }
  for (const list of byLevel.values()) for (const A of list) {
    if (skip.has(A) || A.sx <= A.sz * 4 || A.sz < 0.25 || A.sz > 1.0) continue;
    const pr = A.sz, B = list.find((q) => q !== A && eq(q.sx, A.sx) && eq(q.x, A.x) && eq(q.sz, pr) && q.z < A.z - 1);
    if (!B) continue;
    const x0 = A.x - A.sx / 2 + pr, x1 = A.x + A.sx / 2 - pr, z1 = A.z - pr / 2, z0 = B.z + pr / 2;
    const L = list.find((q) => eq(q.sx, pr) && eq(q.x, x0 - pr / 2) && eq(q.sz, z1 - z0) && eq(q.z, (z0 + z1) / 2)), Rr = list.find((q) => eq(q.sx, pr) && eq(q.x, x1 + pr / 2) && eq(q.sz, z1 - z0) && eq(q.z, (z0 + z1) / 2));
    if (!L || !Rr) continue;
    for (const q of [A, B, L, Rr]) skip.add(q);
    rings.push({ x0, x1, z0, z1, y: A.y - A.sy / 2, h: A.sy, p: pr });
  }
  for (const c of rings) { const big = c.h >= 0.6; ringMould(kit, 'stoneTrim', c.x0, c.x1, c.z0, c.z1, c.y, c.h, c.p, big ? CORNICE : STRING); if (big) dentils(kit, 'stoneTrim', c.x0, c.x1, c.z0, c.z1, c.y, c.h, c.p); }
  // ---- balustraded parapets along the fronts of the classical blocks
  for (const b of world.buildings) {
    if (!['club', 'bank', 'customs', 'block'].includes(b.kind)) continue;
    const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z1 = b.z + b.d / 2, top = rings.filter((c) => eq(c.x0, x0) && eq(c.x1, x1) && eq(c.z1, z1)).sort((a, c) => c.y - a.y)[0];
    if (!top) continue;
    const y = top.y + top.h; balustrade(kit, 'stoneTrim', x0 + 0.3, x1 - 0.3, z1 - 0.05, y);
    for (const x of [x0 + 0.1, x1 - 0.1]) kit.box('stoneTrim', 0.36, 1.0, b.d - 0.4, x, y + 0.5, b.z - 0.15);
    kit.box('stoneTrim', b.w - 0.2, 1.0, 0.36, b.x, y + 0.5, b.z - b.d / 2 + 0.1);
  }

  // ---- domes: ribbed shells on a springing ring; small ones carry a ball
  for (const p of world.pieces) {
    if (p.k !== 'dome') continue;
    skip.add(p);
    const ribs = p.r > 4 ? 24 : 12, n = ribs * 4, rows = [];
    for (let i = 0; i <= 12; i++) { const ph = (i / 12) * Math.PI * 0.488, row = []; for (let k = 0; k < n; k++) { const a = (k / n) * TAU, f = k % 4, m = 1 + (f === 0 ? 0.022 : f === 2 ? -0.004 : 0.004) * Math.cos(ph); row.push(V(p.x + Math.cos(a) * p.r * Math.cos(ph) * m, p.y + p.h * Math.sin(ph), p.z + Math.sin(a) * p.r * Math.cos(ph) * m)); } rows.push(row); }
    kit.skin(rows, { key: p.m, closed: true, capB: p.m, crease: 28 });
    kit.at(p.x, p.y, p.z, () => {
      kit.latheY(p.m, [[p.r * 0.99, -0.02], [p.r * 1.035, 0], [p.r * 1.04, p.r * 0.03], [p.r * 1.0, p.r * 0.05]], 48);
      if (p.r < 3) { kit.latheY(p.m, [[p.r * 0.12, p.h * 0.985], [p.r * 0.14, p.h + p.r * 0.03], [p.r * 0.07, p.h + p.r * 0.07], [p.r * 0.05, p.h + p.r * 0.1]], 12); kit.add(p.m, new THREE.SphereGeometry(p.r * 0.1, 12, 8).translate(0, p.h + p.r * 0.18, 0)); }
    });
  }
  // ---- copper pyramids: batten seams up each face, rolls on the hips, a ball where they meet
  for (const p of world.pieces) {
    if (p.k !== 'pyr' || p.m !== 'copper' || p.w < 4) continue;
    const hw = p.w / 2, n = Math.max(3, Math.round(p.w / 0.9));
    kit.at(p.x, p.y, p.z, () => {
      for (let f = 0; f < 4; f++) kit.with(new THREE.Matrix4().makeRotationY((f * Math.PI) / 2), () => {
        for (let i = 1; i < n; i++) { const u = lerp(-hw, hw, i / n), t = 1 - Math.abs(u) / hw; kit.rod('copper', [u, 0.01, hw * 0.995], [u, p.h * t, Math.abs(u)], 0.028, 0.028, 4, false); }
        kit.rod('copper', [hw, 0, hw], [0, p.h, 0], 0.07, 0.05, 6, false);
        kit.box('copper', p.w + 0.24, 0.12, 0.16, 0, 0.02, hw + 0.04);
      });
      kit.add('copper', new THREE.SphereGeometry(Math.max(0.16, p.w * 0.022), 12, 8).translate(0, p.h + 0.04, 0));
    });
  }

  // ---- the bank: three arched doorways (the openings themselves are square; the arch is the stonework above them)
  const bank = world.buildings.find((b) => b.kind === 'bank');
  if (bank) for (const x of [bank.x - 4, bank.x, bank.x + 4]) kit.at(x, FL, bank.z + bank.d / 2, () => {
    const hw = 1.2, sp = 3.6, ro = hw + 0.42, rows = [];
    for (let k = 0; k <= 20; k++) { const a = (k / 20) * Math.PI, c = Math.cos(a), s = Math.sin(a); rows.push([[hw, 0.02], [hw, 0.16], [hw + 0.1, 0.2], [hw + 0.16, 0.14], [hw + 0.3, 0.14], [ro, 0.08], [ro, 0]].map(([rr, z]) => V(-c * rr, sp + s * rr, z))); }
    kit.skin(rows, { key: 'stoneTrim', crease: 30 });
    kit.add('winDark', new THREE.CircleGeometry(hw, 24, 0, Math.PI).translate(0, sp, 0.03));
    for (let k = 1; k < 6; k++) { const a = (k / 6) * Math.PI; kit.rod('bronze', [0, sp, 0.05], [Math.cos(a) * hw, sp + Math.sin(a) * hw, 0.05], 0.022, 0.022, 4, false); }
    kit.add('bronze', new THREE.TorusGeometry(hw * 0.45, 0.02, 4, 16, Math.PI).translate(0, sp, 0.05));
    kit.box('stoneTrim', hw * 2 + 0.2, 0.2, 0.22, 0, sp, 0.1);                                                   // transom under the fanlight
    kit.box('stoneTrim', 0.46, ro - hw + 0.34, 0.3, 0, sp + (hw + ro) / 2 + 0.07, 0.15);                               // keystone
    for (const s of [-1, 1]) { kit.box('stoneTrim', 0.34, sp, 0.12, s * (hw + 0.25), sp / 2, 0.06); kit.box('stoneTrim', 0.46, 0.18, 0.22, s * (hw + 0.25), sp, 0.11); kit.box('stoneTrim', 0.44, 0.3, 0.18, s * (hw + 0.25), 0.15, 0.09); }
  });

  // ---- the Customs House: Doric entablature and raking cornice on the porch, the tower's clock surrounds, belfry and crown
  const cust = world.buildings.find((b) => b.kind === 'customs');
  if (cust) {
    const zf = cust.z + cust.d / 2 + 2.1, xa = cust.x - 6.4, xb = cust.x + 6.4, yb = FL + 5.5;
    kit.box('stoneTrim', xb - xa + 0.12, 0.07, 0.07, cust.x, yb + 0.52, zf + 0.02);
    for (let i = 0; i < 16; i++) { const x = xa + 0.4 + i * ((xb - xa - 0.8) / 15); for (const dx of [-0.13, 0, 0.13]) kit.box('stoneTrim', 0.09, 0.5, 0.06, x + dx, yb + 0.82, zf + 0.015); kit.box('stoneTrim', 0.4, 0.045, 0.06, x, yb + 0.465, zf + 0.02); for (let g = 0; g < 5; g++) kit.box('stoneTrim', 0.035, 0.04, 0.035, x - 0.16 + g * 0.08, yb + 0.425, zf + 0.02); }
    for (const sx of [-1, 1]) for (const z of [zf - 0.55, zf - 1.55]) for (const dz of [-0.13, 0, 0.13]) kit.box('stoneTrim', 0.06, 0.5, 0.09, cust.x + sx * 6.415, yb + 0.82, z + dz);
    kit.box('stoneTrim', xb - xa + 0.5, 0.14, 2.45, cust.x, yb + 1.2 + 0.03, zf - 0.93);
    const rake = Math.atan2(1.9, 6.4), len = Math.hypot(6.4, 1.9) + 0.35;
    for (const s of [-1, 1]) kit.at(cust.x + s * 3.2, yb + 1.2 + 0.95 + 0.16, zf - 0.02, () => { kit.box('stoneTrim', len, 0.2, 0.62, 0, 0.02, -0.1); kit.box('stoneTrim', len, 0.09, 0.7, 0, 0.16, -0.08); }, 0, 0, -s * rake);
    for (const s of [-1, 0, 1]) kit.at(cust.x + s * 6.5, yb + 1.26 + (s ? 0 : 1.98), zf - 0.2, () => { kit.box('stoneTrim', 0.5, 0.22, 0.5, 0, 0.11, 0); kit.latheY('stoneTrim', [[0.2, 0.22], [0.12, 0.3], [0.2, 0.42], [0.24, 0.56], [0.16, 0.7], [0.05, 0.84], [0.001, 0.86]], 10); });   // acroteria
    for (const c of world.clocks || []) kit.at(c.x, c.y, c.z, () => { kit.add('stoneTrim', new THREE.TorusGeometry(c.r + 0.2, 0.16, 8, 48).scale(1, 1, 0.8)); kit.add('stoneTrim', new THREE.TorusGeometry(c.r + 0.46, 0.07, 6, 48).scale(1, 1, 0.8)); for (let k = 0; k < 4; k++) kit.at(Math.cos(k * 1.5708) * (c.r + 0.34), Math.sin(k * 1.5708) * (c.r + 0.34), 0.06, () => kit.box('stoneTrim', 0.34, 0.5, 0.2, 0, 0, 0), 0, 0, k * 1.5708 + 1.5708); }, c.yaw);
    const top = YV + 30, tx0 = cust.x - 5, tx1 = cust.x + 5, tz0 = -21, tz1 = -11;
    for (const [x, z] of [[tx0, tz0], [tx0, tz1], [tx1, tz0], [tx1, tz1]]) { kit.box('granite', 1.5, 16.9, 1.5, x + (x < cust.x ? 0.55 : -0.55), top + 8.45, z + (z < -16 ? 0.55 : -0.55)); }
    // belfry stage: louvred openings on every face; crown: little obelisks at the set-backs
    for (let f = 0; f < 4; f++) kit.at(cust.x, top + 17.6, -16, () => { for (const u of [-1.5, 1.5]) { kit.box('winDark', 1.3, 2.2, 0.08, u, 1.6, 4.0); kit.box('stoneTrim', 1.62, 0.16, 0.2, u, 2.78, 4.02); kit.box('stoneTrim', 1.62, 0.12, 0.2, u, 0.44, 4.02); for (let s = 0; s < 7; s++) kit.at(u, 0.72 + s * 0.3, 4.05, () => kit.box('stoneTrim', 1.3, 0.035, 0.16, 0, 0, 0), 0, 0.6); for (const e of [-0.72, 0.72]) kit.box('stoneTrim', 0.14, 2.4, 0.16, u + e, 1.6, 4.02); } }, (f * Math.PI) / 2);
    for (const [hw, y] of [[5, top + 17.6], [4, top + 21]]) for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.at(cust.x + sx * (hw - 0.35), y, -16 + sz * (hw - 0.35), () => { kit.box('stoneTrim', 0.56, 0.5, 0.56, 0, 0.25, 0); kit.add('stoneTrim', new THREE.ConeGeometry(0.34, 1.3, 4).rotateY(Math.PI / 4).translate(0, 1.15, 0)); });
    ringMould(kit, 'stoneTrim', cust.x - 4, cust.x + 4, -20, -12, top + 21, 0.36, 0.3, STRING); ringMould(kit, 'stoneTrim', cust.x - 2.6, cust.x + 2.6, -18.6, -13.4, top + 23.6, 0.3, 0.26, STRING);
  }

  // ---- the tower block: buttress fins up the tower, stepping in above the parapet
  const deco = world.buildings.find((b) => b.kind === 'deco');
  if (deco) {
    const top = YV + 40, z1 = deco.z + deco.d / 2;
    for (const x of [deco.x - 6, deco.x - 2.7, deco.x + 2.7, deco.x + 6]) { kit.box('granite', 0.9, 8.54, 0.5, x, top + 4.33, z1 + 0.06); kit.box('granite', 0.66, 1.3, 0.4, x, top + 9.2, z1 - 0.05); kit.box('granite', 0.4, 0.9, 0.3, x, top + 10.3, z1 - 0.12); }
    for (const sz of [-22, z1]) for (const x of [deco.x - 6, deco.x + 6]) kit.box('granite', 1.3, 9.54, 1.3, x + (x < deco.x ? 0.4 : -0.4), top + 4.83, sz + (sz < -16 ? 0.4 : -0.4));      // (fins and corner piers start inside the cornice, not on its underside)
  }

  const built = kit.build(), geo = {};
  for (const key in built) geo[key] = [boxUV(built[key], texSize[key] || 2)];
  return { skip, geo };
}
