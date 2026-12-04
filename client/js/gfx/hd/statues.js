// Bronze, modelled. Where the world generator stands a few boxes for a statue, this draws the sculpture instead:
//   the two lions before the bank on the Bund: lying, forepaws out, one roaring and one at rest, as the real pair are
//   the soldier on the village monument: striding, a standard in his right hand, the rifle held high in his left,
//   a cape streaming behind him
// Drawn only: what one collides with stays the generator's boxes. Skipped on the low setting like the rest of hd/.
import * as THREE from 'three';
import { Kit, lerp, curve } from './build.js';
import { boxUV } from './facades.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), TAU = Math.PI * 2, BZ = 'bronze';
const ball = (kit, x, y, z, rx, ry = rx, rz = rx, seg = 14) => kit.add(BZ, new THREE.SphereGeometry(1, seg, Math.max(6, Math.round(seg * 0.7))).scale(rx, ry, rz).translate(x, y, z));
const sq = (c, e) => Math.sign(c) * Math.pow(Math.abs(c), 2 / e);       // super-ellipse: e = 2 round, higher = squarer

/** Catmull-Rom through rows of numbers, `sub` steps between each pair: turns a short list of stations into a smooth one */
function smooth(st, sub = 3) {
  const out = [], n = st.length, at = (i) => st[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sub; k++) {
    const t = k / sub, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    out.push(b.map((_, j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - 3 * c[j] + d[j] - a[j]) * t * t * t)));
  }
  out.push(st[n - 1].slice());
  return out;
}
/**
 * A limb: rings round a smooth curve through path = [[x, y, z, radius, squash?], …]. `ref` is the direction the ring's
 * width lies along, squash scales it the other way. o.mod(a, f) multiplies the radius (a = angle round, f = 0…1 along).
 */
function limb(kit, path, o = {}) {
  const seg = o.seg || 10, sub = o.sub || 3, n = path.length, m = (n - 1) * sub;
  const cr = new THREE.CatmullRomCurve3(path.map((p) => V(p[0], p[1], p[2])), false, 'centripetal');
  const ref = V(...(o.ref || [1, 0, 0])).normalize(), tg = V(), u = V(), w = V(), rows = [];
  for (let k = 0; k <= m; k++) {
    const f = (k / m) * (n - 1), i = Math.min(n - 2, Math.floor(f)), t = f - i, s = t * t * (3 - 2 * t);
    const r = lerp(path[i][3], path[i + 1][3], s), fl = lerp(path[i][4] ?? 1, path[i + 1][4] ?? 1, s), p = cr.getPoint(k / m);
    cr.getTangent(k / m, tg); u.copy(ref).addScaledVector(tg, -ref.dot(tg)).normalize(); w.crossVectors(u, tg);
    const row = [];
    for (let j = 0; j < seg; j++) { const a = (j / seg) * TAU, rr = r * (o.mod ? o.mod(a, k / m) : 1); row.push(p.clone().addScaledVector(u, Math.cos(a) * rr).addScaledVector(w, Math.sin(a) * rr * fl)); }
    rows.push(row);
    if (k === 0 || k === m) {                                   // round the end off: three more rings on a quarter circle
      const end = [];
      for (const th of [0.5, 1.0, 1.4]) end.push(row.map((q) => p.clone().addScaledVector(tg, (k ? 1 : -1) * r * Math.sin(th)).addScaledVector(q.clone().sub(p), Math.cos(th))));
      if (k) rows.push(...end); else rows.unshift(...end.reverse());
    }
  }
  kit.skin(rows, { key: BZ, closed: true, crease: 80, capA: BZ, capB: BZ });
}
/** a body skinned along z from stations [z, half width, half height, centre height, squareness]; nothing goes below `floor` */
function trunk(kit, st, seg = 20, floor = -1e9) {
  kit.skin(st.map(([z, hw, hh, cy, e]) => { const row = []; for (let j = 0; j < seg; j++) { const a = (j / seg) * TAU; row.push(V(hw * sq(Math.cos(a), e), Math.max(floor, cy - hh * sq(Math.sin(a), e)), z)); } return row; }), { key: BZ, closed: true, crease: 80, capA: BZ, capB: BZ });
}
/** a body skinned up y from stations [y, half width, half depth, centre z, squareness] */
function column(kit, st, seg = 20, caps = true) {
  kit.skin(st.map(([y, hw, hd, cz, e]) => { const row = []; for (let j = 0; j < seg; j++) { const a = (j / seg) * TAU; row.push(V(hw * sq(Math.cos(a), e), y, cz + hd * sq(Math.sin(a), e))); } return row; }), { key: BZ, closed: true, crease: 80, capA: caps ? BZ : null, capB: caps ? BZ : null });
}
/** a sheet of cloth with both faces: P[i][j] */
function cloth(kit, P) { kit.skin(P, { key: BZ, crease: 80 }); kit.skin(P, { key: BZ, crease: 80, flip: true }); }

/** the centre line and ring axes of a limb at m + 1 places along it (for laying things on its surface) */
function frames(path, m) {
  const n = path.length, cr = new THREE.CatmullRomCurve3(path.map((p) => V(p[0], p[1], p[2])), false, 'centripetal'), ref = V(1, 0, 0), out = [];
  for (let k = 0; k <= m; k++) {
    const f = (k / m) * (n - 1), i = Math.min(n - 2, Math.floor(f)), t = f - i, s = t * t * (3 - 2 * t), tg = cr.getTangent(k / m, V());
    const u = ref.clone().addScaledVector(tg, -ref.dot(tg)).normalize();
    out.push({ p: cr.getPoint(k / m), t: tg, u, w: V().crossVectors(u, tg), r: lerp(path[i][3], path[i + 1][3], s) });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the lions
function paw(kit, x, y0, z, w, h, l) {
  ball(kit, x, y0 + h * 0.42, z, w * 0.5, h * 0.6, l * 0.5, 12);
  for (let k = 0; k < 4; k++) { const u = (k - 1.5) / 3; ball(kit, x + u * w * 0.8, y0 + h * 0.36, z + l * 0.36 - Math.abs(u) * l * 0.12, w * 0.14, h * 0.4, l * 0.26, 10); }
}
/** the head, centred on the skull, muzzle along +z */
function lionHead(kit, roar) {
  // skull, the stop, then the upper half of a short broad muzzle down to the line of the mouth
  trunk(kit, smooth([[-0.15, 0.1, 0.1, 0, 2], [-0.08, 0.165, 0.17, 0.01, 2.1], [0, 0.19, 0.186, 0.015, 2.2], [0.07, 0.18, 0.155, 0.005, 2.4], [0.12, 0.152, 0.092, 0, 2.8], [0.19, 0.142, 0.075, -0.008, 3], [0.25, 0.132, 0.066, -0.016, 3], [0.285, 0.09, 0.045, -0.022, 2.4]]), 18);
  limb(kit, [[0, 0.175, 0.0, 0.056, 0.5], [0, 0.105, 0.12, 0.058, 0.5], [0, 0.046, 0.25, 0.05, 0.5]], { seg: 8 });      // the broad bridge of the nose
  kit.box(BZ, 0.1, 0.056, 0.044, 0, -0.004, 0.278, 0.022);                                                     // nose
  for (const s of [-1, 1]) {
    ball(kit, s * 0.062, -0.04, 0.238, 0.068, 0.05, 0.06, 10);                                                 // whisker pads
    ball(kit, s * 0.135, -0.035, 0.05, 0.07, 0.1, 0.09, 10);                                                   // jowls
    ball(kit, s * 0.086, 0.09, 0.108, 0.02, 0.017, 0.017, 8);                                                  // eyes, deep under the brow
    kit.at(s * 0.088, 0.116, 0.078, () => ball(kit, 0, 0, 0, 0.06, 0.024, 0.046, 10), 0, 0.25, s * -0.3);
    kit.at(s * 0.14, 0.165, -0.02, () => ball(kit, 0, 0, 0, 0.046, 0.052, 0.022, 10), s * 0.5);                // ears
    kit.add(BZ, new THREE.ConeGeometry(0.014, 0.055, 6).rotateX(Math.PI).translate(s * 0.076, -0.1, 0.226));   // upper fangs
  }
  // lower jaw, hinged under the ear: dropped when he roars
  kit.at(0, -0.068, 0, () => {
    trunk(kit, smooth([[0.0, 0.12, 0.05, -0.048, 2.4], [0.1, 0.116, 0.044, -0.042, 2.6], [0.19, 0.106, 0.04, -0.038, 2.6], [0.25, 0.07, 0.03, -0.036, 2.2]]), 14);
    ball(kit, 0, -0.07, 0.18, 0.07, 0.038, 0.064, 10);                                                         // chin tuft
    if (roar) { ball(kit, 0, 0.0, 0.12, 0.056, 0.016, 0.1, 10); for (const s of [-1, 1]) kit.add(BZ, new THREE.ConeGeometry(0.013, 0.05, 6).translate(s * 0.066, 0.022, 0.208)); }      // tongue, lower fangs
  }, 0, roar ? 0.46 : 0.02);
}
/** a lion couchant on y = 0, head towards +z, about 1.9 long and 1.0 high. roar: jaws open; side: the flank the tail lies along */
function lion(kit, roar, side) {
  kit.box(BZ, 0.96, 0.07, 1.98, 0, 0.035, 0, 0.02);                                                            // the cast base
  const G = 0.07;
  trunk(kit, smooth([[-0.885, 0.012, 0.012, 0.32, 2], [-0.868, 0.1, 0.11, 0.315, 2], [-0.83, 0.17, 0.19, 0.31, 2], [-0.66, 0.26, 0.26, 0.32, 2.2], [-0.4, 0.275, 0.265, 0.325, 2.4], [-0.12, 0.28, 0.285, 0.345, 2.4], [0.1, 0.285, 0.32, 0.385, 2.4], [0.28, 0.25, 0.33, 0.42, 2.2], [0.4, 0.15, 0.25, 0.44, 2]]), 20, G - 0.02);
  for (const s of [-1, 1]) {
    kit.at(s * 0.235, 0.3, -0.5, () => ball(kit, 0, 0, 0, 0.15, 0.25, 0.31, 16), 0, -0.25);                    // haunch, the thigh folded forward
    ball(kit, s * 0.255, 0.19, -0.27, 0.085, 0.11, 0.12, 10);                                                  // stifle
    limb(kit, [[s * 0.31, G + 0.065, -0.72, 0.07], [s * 0.335, G + 0.06, -0.46, 0.066], [s * 0.345, G + 0.05, -0.22, 0.054]]);      // hind foot along the flank, from the hock
    paw(kit, s * 0.345, G, -0.13, 0.17, 0.11, 0.22);
    ball(kit, s * 0.215, 0.37, 0.2, 0.14, 0.2, 0.2, 12);                                                       // shoulder
    limb(kit, [[s * 0.25, G + 0.105, 0.14, 0.11], [s * 0.25, G + 0.095, 0.34, 0.098], [s * 0.25, G + 0.08, 0.56, 0.082], [s * 0.25, G + 0.066, 0.7, 0.068]], { seg: 12 });      // forearm flat on the base from the elbow
    paw(kit, s * 0.25, G, 0.81, 0.215, 0.135, 0.27);
  }
  // mane: a collar from the withers up round the face, covered with rows of locks lying back along it
  const mane = [[0, 0.36, -0.04, 0.2], [0, 0.5, 0.16, 0.32], [0, 0.66, 0.34, 0.33], [0, 0.77, 0.48, 0.29], [0, 0.8, 0.58, 0.215]];
  limb(kit, mane, { seg: 24, sub: 4 });
  const ROWS = 10, fr = frames(mane, ROWS), down = V(0, -1, 0), nrm = V(), flow = V(), y = V();
  for (let k = 1; k <= ROWS; k++) {
    const f = fr[k], n = Math.round(12 + f.r * 26), fwd = k / ROWS;
    for (let j = 0; j < n; j++) {
      const h = Math.abs(Math.sin(j * 12.9898 + k * 78.233)), a = ((j + (k % 2) * 0.5 + (h - 0.5) * 0.3) / n) * TAU, sz = 0.8 + 0.4 * h;
      nrm.copy(f.u).multiplyScalar(Math.cos(a)).addScaledVector(f.w, Math.sin(a));
      flow.copy(f.t).multiplyScalar(-(1 - fwd * 0.5)).addScaledVector(nrm, 0.25 + 0.5 * fwd).addScaledVector(down, 0.45);
      flow.addScaledVector(f.w, (h - 0.5) * 0.5 * Math.cos(a)).addScaledVector(f.u, -(h - 0.5) * 0.5 * Math.sin(a)); flow.addScaledVector(nrm, -flow.dot(nrm) * 0.75).normalize(); y.crossVectors(nrm, flow).normalize(); const z = V().crossVectors(flow, y);
      const at = f.p.clone().addScaledVector(nrm, f.r * 0.96);
      kit.with(new THREE.Matrix4().makeBasis(flow.clone(), y.clone(), z).setPosition(at), () => ball(kit, 0.05 * sz, 0, 0, 0.12 * sz, 0.043 * sz, 0.034 * sz, 8));
    }
  }
  kit.at(0, 0.8, 0.6, () => lionHead(kit, roar), 0, roar ? -0.16 : 0.04);
  // tail: off the rump, round the haunch, the tuft lying on the base
  kit.tube(BZ, [[0, 0.34, -0.8], [side * 0.03, 0.26, -0.9], [side * 0.12, 0.13, -0.94], [side * 0.32, 0.1, -0.93], [side * 0.43, 0.1, -0.8], [side * 0.44, 0.1, -0.62]], 0.032, 8);
  ball(kit, side * 0.44, 0.115, -0.54, 0.05, 0.045, 0.1, 10);
}

// ------------------------------------------------------------------------------------------------ the soldier
/** a bolt-action rifle with its bayonet fixed: barrel along +x, sights up (+y), gripped at the origin */
function rifle(kit) {
  const st = smooth([[-0.42, 0.058, 0.018, -0.036], [-0.3, 0.05, 0.021, -0.03], [-0.16, 0.03, 0.02, -0.012], [-0.05, 0.033, 0.023, -0.006], [0.3, 0.025, 0.02, -0.006], [0.47, 0.02, 0.018, -0.004]], 2);
  kit.skin(st.map(([x, hy, hz, cy]) => { const row = []; for (let j = 0; j < 8; j++) { const a = (j / 8) * TAU; row.push(V(x, cy + hy * sq(Math.cos(a), 3), -hz * sq(Math.sin(a), 3))); } return row; }), { key: BZ, closed: true, crease: 60, capA: BZ, capB: BZ });
  kit.rod(BZ, [-0.08, 0.016, 0], [0.62, 0.014, 0], 0.012, 0.01, 8);                                            // barrel
  kit.rod(BZ, [-0.15, 0.018, 0], [0.03, 0.018, 0], 0.017, 0.017, 8);                                           // receiver
  kit.rod(BZ, [-0.1, 0.02, 0], [-0.1, 0.012, 0.05], 0.006, 0.006, 6); ball(kit, -0.1, 0.01, 0.055, 0.012, 0.012, 0.012, 8);      // bolt handle
  kit.box(BZ, 0.07, 0.045, 0.024, -0.03, -0.05, 0, 0.006);                                                     // magazine
  for (const x of [0.26, 0.44]) kit.rod(BZ, [x, 0.004, 0], [x + 0.022, 0.004, 0], 0.028, 0.028, 8);            // barrel bands
  kit.box(BZ, 0.012, 0.022, 0.006, 0.6, 0.03, 0);                                                              // fore sight
  kit.rod(BZ, [0.6, -0.004, 0], [0.9, 0.006, 0], 0.007, 0.0025, 6);                                            // bayonet
  kit.tube(BZ, [[-0.33, -0.085, 0.012], [-0.1, -0.135, 0.02], [0.12, -0.115, 0.02], [0.27, -0.035, 0.012]], 0.007, 5);           // sling, hanging slack
}
/** life size, standing on y = 0 and striding towards +z in a greatcoat; the staff of the standard in the right hand (−x) */
function soldier(kit) {
  const G = 0.05, SX = -0.446, sz = (y) => 0.37 - 0.0467 * y;                                                   // the staff leans back a little
  kit.box(BZ, 0.78, G, 1.0, -0.13, G / 2, -0.03, 0.012);                                                       // the cast base
  // boots below the coat, the right leg leading and the rear foot on its toes
  limb(kit, [[-0.11, 0.62, 0.16, 0.09], [-0.122, 0.48, 0.2, 0.086], [-0.128, 0.3, 0.21, 0.08], [-0.13, 0.14, 0.215, 0.072]]);
  kit.box(BZ, 0.13, 0.11, 0.33, -0.13, G + 0.053, 0.29, 0.05);
  limb(kit, [[0.105, 0.64, -0.13, 0.09], [0.115, 0.5, -0.21, 0.086], [0.121, 0.33, -0.32, 0.08], [0.125, 0.19, -0.42, 0.072]]);
  kit.at(0.125, G + 0.095, -0.385, () => kit.box(BZ, 0.13, 0.11, 0.31, 0, 0, 0, 0.05), 0, 0.5);
  // greatcoat: [y, half width, half depth, centre z]; the skirt swings with the stride and falls in folds
  const ST = [[0.4, 0.275, 0.37, -0.045], [0.6, 0.245, 0.295, -0.025], [0.82, 0.21, 0.192, 0], [1.0, 0.18, 0.134, 0.006], [1.06, 0.18, 0.134, 0.01], [1.16, 0.192, 0.14, 0.018], [1.3, 0.214, 0.15, 0.03], [1.41, 0.212, 0.132, 0.03], [1.465, 0.158, 0.108, 0.026], [1.5, 0.078, 0.074, 0.022], [1.6, 0.064, 0.066, 0.03]];
  const S = [1, 2, 3].map((k) => curve(ST.map((r) => [r[0], r[k]]))), frontZ = (x, y) => S[2](y) + S[1](y) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / S[0](y), 2.5)), 0.4);
  {
    const ys = smooth(ST, 3).map((r) => r[0]), seg = 40, rows = [];
    for (const y0 of ys) { const sk = Math.max(0, (1.0 - y0) / 0.6), row = []; for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU, fold = 1 + 0.07 * sk * sk * Math.sin(a * 7 + 1.3) + 0.03 * sk * Math.sin(a * 13);
      row.push(V(S[0](y0) * sq(Math.cos(a), 2.5) * fold, y0 - 0.014 * sk * sk * Math.sin(a * 3 + 2), S[2](y0) + S[1](y0) * sq(Math.sin(a), 2.5) * fold));
    } rows.push(row); }
    kit.skin(rows, { key: BZ, closed: true, crease: 80, capA: BZ, capB: BZ });
  }
  column(kit, [[0.995, 0.178, 0.132, 0.006, 2.5], [1.002, 0.189, 0.143, 0.006, 2.5], [1.058, 0.189, 0.143, 0.01, 2.5], [1.065, 0.178, 0.132, 0.01, 2.5]], 24, false);      // belt
  kit.box(BZ, 0.055, 0.046, 0.016, 0, 1.03, frontZ(0, 1.03) + 0.012);
  for (let k = 0; k < 5; k++) for (const s of [-1, 1]) { const y = 1.115 + k * 0.072; ball(kit, s * 0.058, y, frontZ(0.058, y) + 0.002, 0.015, 0.015, 0.009, 8); }        // two rows of buttons
  column(kit, smooth([[1.45, 0.095, 0.09, 0.022, 2.2], [1.485, 0.109, 0.101, 0.02, 2.2], [1.52, 0.1, 0.094, 0.02, 2.2], [1.545, 0.07, 0.07, 0.024, 2.2]], 2), 16);        // the collar, a soft roll round the neck
  for (const s of [-1, 1]) {
    kit.at(s * 0.105, 1.01, frontZ(0.105, 1.01) - 0.004, () => kit.box(BZ, 0.082, 0.095, 0.045, 0, 0, 0, 0.012), s * 0.45);                                                   // cartridge pouches
    kit.at(s * 0.165, 1.468, 0.022, () => kit.box(BZ, 0.12, 0.014, 0.056, 0, 0, 0, 0.004), 0, 0, s * -0.3);    // shoulder boards
  }
  // pack and rolled blanket on the back, canteen on the hip
  kit.box(BZ, 0.25, 0.24, 0.085, 0, 1.24, -0.172, 0.036);
  kit.rod(BZ, [-0.15, 1.39, -0.16], [0.15, 1.39, -0.16], 0.042, 0.042, 10);
  for (const s of [-1, 1]) { kit.tube(BZ, [[s * 0.1, 1.14, -0.13], [s * 0.115, 1.4, -0.115], [s * 0.118, 1.475, 0.02], [s * 0.112, 1.36, 0.155], [s * 0.1, 1.07, 0.146]], 0.014, 5); ball(kit, s * 0.15, 1.39, -0.16, 0.012, 0.044, 0.044, 10); }
  ball(kit, -0.19, 0.93, -0.1, 0.052, 0.068, 0.038, 10); kit.rod(BZ, [-0.19, 0.99, -0.1], [-0.19, 1.025, -0.1], 0.015, 0.012, 6);
  // left arm thrown up, the rifle gripped at its balance and pointing forward and up
  limb(kit, [[0.17, 1.39, 0.025, 0.09], [0.235, 1.455, 0.03, 0.088], [0.31, 1.55, 0.037, 0.076], [0.378, 1.668, 0.05, 0.067], [0.402, 1.79, 0.09, 0.061], [0.411, 1.88, 0.12, 0.058]]);
  kit.at(0.415, 1.962, 0.146, () => { kit.box(BZ, 0.08, 0.095, 0.105, 0, 0, 0, 0.02); kit.box(BZ, 0.03, 0.07, 0.04, -0.045, 0.012, 0.02, 0.012); }, 0, -0.52);
  const d = V(0, 0.5, 0.866), up = V(0, 0.866, -0.5);
  kit.with(new THREE.Matrix4().makeBasis(d, up, V().crossVectors(d, up)).setPosition(0.415, 1.965, 0.145), () => rifle(kit));
  // right arm forward to the staff
  limb(kit, [[-0.17, 1.4, 0.025, 0.09], [-0.232, 1.385, 0.04, 0.088], [-0.282, 1.285, 0.075, 0.076], [-0.335, 1.15, 0.12, 0.067], [-0.388, 1.22, 0.215, 0.061], [-0.425, 1.283, 0.282, 0.058]]);
  kit.at(SX, 1.335, sz(1.335), () => { kit.box(BZ, 0.08, 0.105, 0.095, 0, 0, 0, 0.02); kit.box(BZ, 0.03, 0.04, 0.07, 0.045, 0.02, 0.012, 0.012); }, 0.3);
  kit.rod(BZ, [SX, G - 0.01, sz(0)], [SX, 2.62, sz(2.62)], 0.02, 0.017, 8);
  kit.at(SX, 2.62, sz(2.62), () => kit.latheY(BZ, [[0.019, -0.01], [0.034, 0.012], [0.034, 0.03], [0.02, 0.045], [0.03, 0.075], [0.021, 0.13], [0.001, 0.21]], 10), 0, -0.047);      // spear-head finial
  // the standard, streaming back over his shoulder
  {
    const L = 0.8, HH = 0.52, nu = 18, nv = 6, P = [];
    for (let i = 0; i <= nu; i++) { const u = i / nu, row = []; for (let j = 0; j <= nv; j++) {
      const v = j / nv, y = 2.06 + HH * v, wave = Math.sin(TAU * (1.55 * u - 0.3 * v) + 0.5), amp = 0.078 * Math.pow(u, 0.8);
      row.push(V(SX + amp * wave, y - 0.2 * u * u - 0.03 * u * Math.sin(TAU * u + 1), sz(y) - 0.016 - L * u * (1 - 0.06 * u * Math.abs(wave))));
    } P.push(row); }
    cloth(kit, P);
  }
  // head, chin up; the helmet low over the brow
  kit.at(0, 1.61, 0.032, () => {
    ball(kit, 0, 0.1, 0.008, 0.078, 0.098, 0.092, 16);                                                         // skull
    ball(kit, 0, 0.044, 0.03, 0.068, 0.07, 0.072, 12);                                                         // jaw
    ball(kit, 0, 0.002, 0.064, 0.042, 0.026, 0.03, 8);                                                         // chin
    kit.at(0, 0.09, 0.098, () => kit.add(BZ, new THREE.ConeGeometry(0.021, 0.06, 4, 1).rotateY(Math.PI / 4)), 0, -0.25);      // nose: a plain wedge
    ball(kit, 0, 0.12, 0.072, 0.07, 0.016, 0.03, 10);                                                          // brow
    for (const s of [-1, 1]) ball(kit, s * 0.077, 0.09, 0.005, 0.012, 0.03, 0.02, 8);                          // ears
    kit.at(0, 0.118, 0.008, () => {
      kit.latheY(BZ, [[0.122, -0.016], [0.114, -0.004], [0.11, 0.025], [0.102, 0.06], [0.085, 0.092], [0.055, 0.114], [0.025, 0.124], [0.001, 0.126]], 20);
      kit.add(BZ, new THREE.RingGeometry(0.06, 0.122, 20).rotateX(Math.PI / 2).translate(0, -0.016, 0));      // under the rim
    }, 0, -0.1);
  }, 0, -0.12);
}

/** → { skip: Set of the generator's pieces these replace, geo: { bronze: [geometry] } }, or null when there is nothing to do */
export function hdStatues(world, gfx, texSize) {
  if (!gfx || gfx.qualityName === 'low') return null;
  const skip = new Set(), kit = new Kit(), bz = world.pieces.filter((p) => p.m === BZ), eq = (a, b) => Math.abs(a - b) < 2e-3;
  // the bank's lions: a long box for the body, a smaller one for the head at its +z end
  const bodies = bz.filter((p) => p.k === 'box' && eq(p.sz, 1.6) && eq(p.sx, 0.64) && !p.tilt), mid = bodies.reduce((s, p) => s + p.x, 0) / (bodies.length || 1);
  for (const p of bodies) {
    const head = bz.find((q) => q.k === 'box' && q !== p && eq(q.x, p.x) && eq(q.sy, 0.6) && Math.abs(q.z - p.z) < 1.2);
    if (!head) continue;
    skip.add(p); skip.add(head);
    const left = p.x <= mid;                                                                                   // seen from the street: the roaring one is on the left
    kit.at(p.x, p.y - p.sy / 2, p.z - 0.05, () => lion(kit, left, left ? -1 : 1), p.yaw || 0);
  }
  // the monument's soldier: everything in bronze above the foot of the staff
  const head = bz.find((p) => p.k === 'cyl' && eq(p.r, 0.36)), staff = bz.find((p) => p.k === 'pole');
  if (head && staff) {
    const fig = bz.filter((p) => p.y >= staff.y - 0.01 && Math.hypot(p.x - head.x, p.z - head.z) < 4);
    fig.forEach((p) => skip.add(p));
    kit.at(head.x, staff.y, head.z, () => soldier(kit), (fig.find((p) => p.k === 'box') || {}).yaw || 0, 0, 0, 2.8);
  }
  if (!skip.size) return null;
  return { skip, geo: { [BZ]: [boxUV(kit.build()[BZ], texSize[BZ] || 2)] } };
}
