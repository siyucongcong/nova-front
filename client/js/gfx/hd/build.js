// A small modelling kit for the detailed vehicles and props (hd/*.js). Everything is generated when the game loads; there
// are no model files for these. The main tool is `skin`: a grid of points (stations along the body, each a ring of points
// around it) turned into a smooth surface whose quads can each go to a different material — paint, glass, canvas — with
// creases kept sharp where the surface really folds, and thin trim strips laid along any grid line (window rubbers,
// chrome mouldings, door shut lines).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _a = V(), _b = V(), _c = V(), _n = V();

/** collects geometry per material key; `build()` merges each key into one BufferGeometry (position, normal, uv) */
export class Kit {
  constructor() { this.parts = {}; this.stack = []; this.m = new THREE.Matrix4(); }
  /** all geometry added inside fn is transformed by the given matrix (nestable) */
  with(matrix, fn) { this.stack.push(this.m.clone()); this.m.multiply(matrix); fn(); this.m = this.stack.pop(); return this; }
  at(x, y, z, fn, ry = 0, rx = 0, rz = 0, s = 1) { return this.with(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V(s, s, s)), fn); }
  /** same geometry on both sides of the centre plane z = 0 */
  mirror(fn) { fn(1); this.with(new THREE.Matrix4().makeScale(1, 1, -1), () => fn(-1)); return this; }
  add(key, geo) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(this.m);
    if (this.m.determinant() < 0) {                    // mirrored: restore the winding
      const p = g.attributes.position.array, n = g.attributes.normal.array, u = g.attributes.uv.array;
      for (let i = 0; i < p.length; i += 9) { for (const [arr, w] of [[p, 3], [n, 3]]) for (let k = 0; k < w; k++) { const t = arr[i + 3 + k]; arr[i + 3 + k] = arr[i + 6 + k]; arr[i + 6 + k] = t; } const j = (i / 9) * 6; for (let k = 0; k < 2; k++) { const t = u[j + 2 + k]; u[j + 2 + k] = u[j + 4 + k]; u[j + 4 + k] = t; } }
    }
    (this.parts[key] ||= []).push(g);
    return this;
  }
  box(key, sx, sy, sz, x = 0, y = 0, z = 0, r = 0) { return this.add(key, (r > 0 ? new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(r, sx / 2, sy / 2, sz / 2)) : new THREE.BoxGeometry(sx, sy, sz)).translate(x, y, z)); }
  /** cylinder from a to b (arrays), radii ra → rb */
  rod(key, a, b, ra, rb = ra, seg = 10, caps = true) {
    _a.set(...a); _b.set(...b); const len = _a.distanceTo(_b); if (len < 1e-6) return this;
    const g = new THREE.CylinderGeometry(rb, ra, len, seg, 1, !caps); g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), _b.clone().sub(_a).normalize())); g.translate(_a.x, _a.y, _a.z);
    return this.add(key, g);
  }
  /** tube through points (arrays), optionally closed */
  tube(key, pts, r, seg = 8, closed = false, tension = 0.5) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => V(...p)), closed, 'catmullrom', tension);
    return this.add(key, new THREE.TubeGeometry(curve, Math.max(8, pts.length * 6), r, seg, closed));
  }
  /** surface of revolution about the local x axis (wheels, lamps): profile = [[radius, x], …] */
  latheX(key, profile, seg = 24, x = 0, y = 0, z = 0) { return this.add(key, new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg).rotateZ(-Math.PI / 2).translate(x, y, z)); }
  /** … about the local z axis (road wheels: the axle runs across the vehicle) */
  latheZ(key, profile, seg = 24, x = 0, y = 0, z = 0) { return this.add(key, new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg).rotateX(Math.PI / 2).translate(x, y, z)); }
  latheY(key, profile, seg = 24, x = 0, y = 0, z = 0) { return this.add(key, new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg).translate(x, y, z)); }

  /**
   * Skin a grid of points. P[i][j] = Vector3; i runs along the body, j around it.
   *   o.closed   the ring j wraps round (last point joins the first)
   *   o.mat      (i, j) → material key for the quad between stations i,i+1 and points j,j+1 (null = leave a hole); default o.key
   *   o.crease   angle in degrees above which an edge is left sharp (default 38)
   *   o.flip     reverse the facing
   *   o.capA / o.capB  material key: close the first / last ring with a fan
   *   o.inner    { key, d }: also build a liner d metres inside the non-glass quads, facing inwards (what is seen through the windows)
   * Returns { P, N } (grid normals, for laying trims).
   */
  skin(P, o = {}) {
    const ni = P.length, nj = P[0].length, cl = !!o.closed, qj = cl ? nj : nj - 1, J = (j) => (cl ? (j + nj) % nj : j);
    const mat = o.mat || (() => o.key), cosC = Math.cos(((o.crease ?? 38) * Math.PI) / 180), flip = o.flip ? -1 : 1;
    // face normals
    const FN = [];
    for (let i = 0; i < ni - 1; i++) { FN.push([]); for (let j = 0; j < qj; j++) {
      const p00 = P[i][j], p10 = P[i + 1][j], p01 = P[i][J(j + 1)], p11 = P[i + 1][J(j + 1)];
      _a.subVectors(p11, p00); _b.subVectors(p01, p10); const n = V().crossVectors(_a, _b).multiplyScalar(flip); const l = n.length(); if (l > 1e-12) n.multiplyScalar(1 / l); FN[i].push(n);
    } }
    const fn = (i, j) => (i < 0 || i >= ni - 1 ? null : cl ? FN[i][(j + nj) % nj] : j < 0 || j >= qj ? null : FN[i][j]);
    // smooth normal for the corner of quad (qi, qj) at grid vertex (i, j): average the neighbouring faces that are not across a crease
    const corner = (qi, qjj, i, j, out) => { const f = FN[qi][qjj]; out.set(0, 0, 0); for (const [a, b] of [[i - 1, j - 1], [i - 1, j], [i, j - 1], [i, j]]) { const g = fn(a, b); if (g && g.lengthSq() > 0.5 && g.dot(f) >= cosC) out.add(g); } if (out.lengthSq() < 1e-9) out.copy(f); return out.normalize(); };
    const acc = {}, push = (key, p, n, u, v) => { const a = (acc[key] ||= { p: [], n: [], u: [] }); a.p.push(p.x, p.y, p.z); a.n.push(n.x, n.y, n.z); a.u.push(u, v); };
    const N = P.map((row) => row.map(() => V()));
    for (let i = 0; i < ni - 1; i++) for (let j = 0; j < qj; j++) {
      const key = mat(i, j), j1 = J(j + 1);
      const c = [[i, j, j], [i + 1, j, j], [i + 1, j1, j + 1], [i, j1, j + 1]].map(([a, b, bu]) => ({ p: P[a][b], n: corner(i, j, a, b, V()), u: a / (ni - 1), v: bu / (cl ? nj : nj - 1) }));
      if (!key) continue;
      const order = flip > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      if (FN[i][j].lengthSq() < 0.5) continue;                 // collapsed quad
      for (const k of order) push(key, c[k].p, c[k].n, c[k].u, c[k].v);
      if (o.inner && key !== 'glass') { const d = o.inner.d ?? 0.02; for (const k of [order[0], order[2], order[1], order[3], order[5], order[4]]) { _c.copy(c[k].p).addScaledVector(c[k].n, -d); _n.copy(c[k].n).negate(); push(o.inner.key, _c, _n, c[k].u, c[k].v); } }
    }
    // grid normals (plain average of the faces around each vertex) for trims
    for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) { const n = N[i][j]; for (const [a, b] of [[i - 1, j - 1], [i - 1, j], [i, j - 1], [i, j]]) { const g = fn(a, b); if (g) n.add(g); } if (n.lengthSq() > 1e-9) n.normalize(); else n.set(0, 1, 0); }
    for (const [cap, i, s] of [[o.capA, 0, -1], [o.capB, ni - 1, 1]]) if (cap) {
      const ring = P[i], cen = V(); ring.forEach((p) => cen.add(p)); cen.multiplyScalar(1 / nj);
      const nn = V(); for (let j = 0; j < nj; j++) { _a.subVectors(ring[j], cen); _b.subVectors(ring[(j + 1) % nj], cen); nn.add(_c.crossVectors(_a, _b)); } nn.normalize();
      const dir = V().subVectors(P[Math.min(ni - 1, Math.max(0, i + s))][0], P[Math.min(ni - 1, Math.max(0, i - s))][0]); const out = nn.dot(dir) * s >= 0 ? 1 : -1; nn.multiplyScalar(out);
      for (let j = 0; j < (cl ? nj : nj - 1); j++) { const a = ring[j], b = ring[(j + 1) % nj]; push(cap, cen, nn, 0.5, 0.5); if (out > 0) { push(cap, a, nn, 0, 0); push(cap, b, nn, 1, 0); } else { push(cap, b, nn, 1, 0); push(cap, a, nn, 0, 0); } }
    }
    for (const key in acc) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(acc[key].p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(acc[key].n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(acc[key].u, 2)); this.add(key, g); }
    return { P, N };
  }
  /**
   * A raised strip along a polyline of grid vertices of a skinned surface: path = [[i, j], …].
   * w = width across, h = how far it stands off the surface; cross-section is a low trapezium (3 faces).
   */
  trim(key, grid, path, w = 0.02, h = 0.006) {
    const { P, N } = grid, nj = P[0].length, pts = path.map(([i, j]) => ({ p: P[i][((j % nj) + nj) % nj], n: N[i][((j % nj) + nj) % nj] })).filter((q, k, a) => k === 0 || q.p.distanceToSquared(a[k - 1].p) > 1e-10);
    if (pts.length < 2) return this;
    const rows = pts.map((q, k) => {
      const t = V().subVectors(pts[Math.min(pts.length - 1, k + 1)].p, pts[Math.max(0, k - 1)].p).normalize(), s = V().crossVectors(q.n, t).normalize();
      return [q.p.clone().addScaledVector(s, -w / 2).addScaledVector(q.n, 0.0005), q.p.clone().addScaledVector(s, -w * 0.32).addScaledVector(q.n, h), q.p.clone().addScaledVector(s, w * 0.32).addScaledVector(q.n, h), q.p.clone().addScaledVector(s, w / 2).addScaledVector(q.n, 0.0005)];
    });
    this.skin(rows, { key, crease: 50 });
    return this;
  }
  build() { const out = {}; for (const k in this.parts) { out[k] = mergeGeometries(this.parts[k]); this.parts[k].forEach((g) => g.dispose()); } this.parts = {}; return out; }
}

/** half-ring → full ring mirrored across z = 0: pts = [[z, y], …] from the bottom centre (z = 0) up and over to the top centre (z = 0) */
export function ring(x, half) {
  const out = half.map(([z, y]) => V(x, y, z));
  for (let k = half.length - 2; k >= 1; k--) out.push(V(x, half[k][1], -half[k][0]));
  return out;
}
/** points of a quarter super-ellipse from (a, 0) to (0, b), n + 1 points, exponent e (2 = ellipse, higher = squarer) */
export function arc(a, b, n, e = 2) { const out = []; for (let k = 0; k <= n; k++) { const t = (k / n) * Math.PI * 0.5, c = Math.cos(t), s = Math.sin(t); out.push([a * Math.pow(c, 2 / e), b * Math.pow(s, 2 / e)]); } return out; }
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** piecewise-linear (or smooth) curve through [x, value] knots, x increasing */
export function curve(knots, smooth = true) {
  return (x) => { if (x <= knots[0][0]) return knots[0][1]; for (let k = 1; k < knots.length; k++) if (x <= knots[k][0]) { let t = (x - knots[k - 1][0]) / (knots[k][0] - knots[k - 1][0]); if (smooth) t = t * t * (3 - 2 * t); return lerp(knots[k - 1][1], knots[k][1], t); } return knots[knots.length - 1][1]; };
}

/**
 * A road wheel, axle along z, centred on the origin: pressed-steel disc, chrome hub cap, tyre with a rounded shoulder and
 * tread grooves. o.side = 1 / -1 says which face is the one people see (the other gets a plain disc); 0 = both dressed.
 */
export function wheel(kit, r, w, o = {}) {
  const rim = o.rim ?? r * 0.62, hw = w / 2, seg = o.seg || 28, rb = rim + (r - rim) * 0.35;
  // tyre profile [radius, z]: bead, sidewall bulge, shoulder, tread
  const tyre = [[rim, -hw * 0.82], [rb, -hw * 1.04], [r * 0.93, -hw * 1.0], [r * 0.985, -hw * 0.8], [r, -hw * 0.5], [r, hw * 0.5], [r * 0.985, hw * 0.8], [r * 0.93, hw * 1.0], [rb, hw * 1.04], [rim, hw * 0.82]];
  kit.latheZ(o.tyre || 'rubber', tyre, seg);
  for (const gz of o.grooves ?? [-0.26, 0, 0.26]) kit.latheZ(o.groove || 'dark', [[r * 1.002, gz * w - 0.006], [r * 1.002, gz * w + 0.006]], seg);
  // a lathe profile faces +z when its radius falls along it, -z when it rises: write each one for the +z face and turn it round for the other
  const face = (key, prof, s) => kit.latheZ(key, s > 0 ? prof : prof.map(([rr, z]) => [rr, -z]).reverse(), seg);
  for (const s of [-1, 1]) {
    const dressed = !o.side || o.side === s, f = hw * 0.55;
    if (o.white && dressed) { const r1 = rim + (r - rim) * (o.whiteTo ?? 0.56), off = 0.003; face('white', [[r1, hw * lerp(1.04, 1.0, (r1 - rb) / (r * 0.93 - rb)) + off], [rb, hw * 1.04 + off], [rim + 0.006, hw * lerp(0.82, 1.04, 0.006 / (rb - rim)) + off]], s); }
    if (!dressed) { face(o.disc || 'steel', [[rim, hw * 0.84], [rim * 0.6, f], [0.001, f]], s); continue; }
    // dished disc with a rolled rim edge, then the hub cap
    face(o.disc || 'steel', [[rim * 1.0, hw * 0.84], [rim * 0.94, hw * 0.9], [rim * 0.86, hw * 0.74], [rim * 0.6, f], [rim * 0.3, f + hw * 0.12], [0.001, f + hw * 0.12]], s);
    if (o.cap !== false) { const c0 = f + hw * 0.1, cr = rim * (o.capR ?? 0.5); face(o.capKey || 'chrome', [[cr, c0], [cr * 0.92, c0 + 0.02], [cr * 0.6, c0 + 0.045], [cr * 0.25, c0 + 0.058], [0.001, c0 + 0.06]], s); }
    if (o.holes) for (let k = 0; k < o.holes; k++) { const a = (k / o.holes) * Math.PI * 2; kit.add('dark', new THREE.CircleGeometry(rim * 0.09, 10).rotateY(s > 0 ? 0 : Math.PI).translate(Math.cos(a) * rim * 0.72, Math.sin(a) * rim * 0.72, s * (f + hw * 0.2 + 0.004))); }
  }
  return kit;
}
