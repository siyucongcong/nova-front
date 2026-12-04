// Broad-leaved trees grown branch by branch (trunk with a root flare, limbs, boughs, twigs) and dressed with leaf sprays
// from client/assets/tex/foliage_* (scanned leaves, see tools/assets/build-foliage.mjs). The simple tree is a trunk with
// two sticks and 54 leaf cards. Two levels of detail of the same tree: the near one for the trees around the player, the
// far one for all the others; `lodInstances` moves the instances between the two as the camera moves.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** direction at angle `a` from `d`, turned `b` round it */
function fork(d, a, b) {
  const u = Math.abs(d.y) < 0.95 ? V(0, 1, 0).cross(d).normalize() : V(1, 0, 0).cross(d).normalize(), w = d.clone().cross(u);
  return d.clone().multiplyScalar(Math.cos(a)).addScaledVector(u, Math.cos(b) * Math.sin(a)).addScaledVector(w, Math.sin(b) * Math.sin(a)).normalize();
}

// the tree as lines: branches { pts, rad, depth } and sprays { p, axis, size, cell }
function skeleton(seed) {
  const r = rng(seed), B = [], sprays = [];
  const grow = (p0, dir, len, r0, depth, n, wander, lift, taper = 0.42) => {
    const pts = [p0.clone()], rad = [r0], d = dir.clone();
    for (let i = 1; i <= n; i++) { d.x += (r() - 0.5) * wander; d.z += (r() - 0.5) * wander; d.y += lift; d.normalize(); pts.push(pts[i - 1].clone().addScaledVector(d, len / n)); rad.push(r0 * (1 - taper * (i / n))); }
    const b = { pts, rad, depth }; B.push(b);
    return { b, end: pts[n], dir: d.clone(), r: rad[n], at: (t) => { const f = t * n, i = Math.min(n - 1, f | 0); return { p: pts[i].clone().lerp(pts[i + 1], f - i), d: pts[i + 1].clone().sub(pts[i]).normalize(), r: rad[i] + (rad[i + 1] - rad[i]) * (f - i) }; } };
  };
  const spray = (p, d, k = 1) => { const a = fork(d, 0.25 + r() * 0.75, r() * 6.283); a.y -= 0.12 + r() * 0.3; sprays.push({ p: p.clone(), axis: a.normalize(), size: (1.3 + r() * 0.5) * k, cell: (r() * 4) | 0, roll: r() * 6.283, shade: 0.86 + r() * 0.26, hue: r() }); };
  const twig = (from, d0, len, r0) => { const t = grow(from, d0, len, r0, 3, 3, 0.5, -0.03, 0.55); for (const u of [0.25, 0.45, 0.65, 0.85]) { const q = t.at(u); spray(q.p, q.d); } spray(t.end, t.dir, 1.1); spray(t.end, t.dir); spray(t.end, t.dir, 0.9); };
  const bough = (from, d0, len, r0) => {
    const s = grow(from, d0, len, r0, 2, 4, 0.42, 0.03, 0.5), b0 = r() * 6.283;
    for (let i = 0; i < 2; i++) twig(s.end, fork(s.dir, 0.4 + r() * 0.3, b0 + i * Math.PI + r() * 0.6), 0.85 + r() * 0.35, s.r * 0.8);
    const m = s.at(0.45 + r() * 0.2); twig(m.p, fork(m.d, 0.8 + r() * 0.3, r() * 6.283), 0.8 + r() * 0.35, m.r * 0.6);
    for (const u of [0.35, 0.55, 0.75, 0.95]) { const q = s.at(u); spray(q.p, q.d); }
  };
  const limb = (from, d0, len, r0) => {
    const s = grow(from, d0, len, r0, 1, 5, 0.3, 0.07, 0.45), b0 = r() * 6.283;
    for (let i = 0; i < 2; i++) bough(s.end, fork(s.dir, 0.42 + r() * 0.25, b0 + i * Math.PI + r() * 0.5), 1.3 + r() * 0.4, s.r * 0.78);
    const m = s.at(0.5 + r() * 0.15); bough(m.p, fork(m.d, 0.75 + r() * 0.3, r() * 6.283), 1.2 + r() * 0.4, m.r * 0.6);
    for (const u of [0.65, 0.85]) { const q = s.at(u); spray(q.p, q.d, 1.1); }          // some leaf inside the crown as well
  };
  const trunk = grow(V(0, 0, 0), V((r() - 0.5) * 0.06, 1, (r() - 0.5) * 0.06), 2.9 + r() * 0.5, 0.31, 0, 6, 0.07, 0.3, 0.26);
  const n = 4, a0 = r() * 6.283;
  for (let i = 0; i < n; i++) { const from = trunk.at(i % 2 ? 0.86 : 1).p; limb(from, fork(trunk.dir, 0.55 + r() * 0.3, a0 + (i / n) * 6.283 + (r() - 0.5) * 0.5), 1.9 + r() * 0.55, trunk.r * (0.6 + r() * 0.1)); }
  limb(trunk.end, fork(trunk.dir, 0.12 + r() * 0.12, r() * 6.283), 2.2 + r() * 0.4, trunk.r * 0.72);       // the leader
  // the crown: where the sprays are, for shading
  const c = V(0, 0, 0); for (const s of sprays) c.add(s.p); c.multiplyScalar(1 / sprays.length); let R = 0; for (const s of sprays) R = Math.max(R, s.p.distanceTo(c));
  return { B, sprays, centre: c, R };
}

// a branch as a tube; radial = sides, step = use every step-th point
function tube(b, radial, step, out) {
  const pts = [], rad = []; for (let i = 0; i < b.pts.length; i += step) { pts.push(b.pts[i]); rad.push(b.rad[i]); }
  if (pts[pts.length - 1] !== b.pts[b.pts.length - 1]) { pts.push(b.pts[b.pts.length - 1]); rad.push(b.rad[b.rad.length - 1]); }
  const rings = [], tan = V(0, 0, 0), nrm = V(1, 0, 0), bin = V(0, 0, 0); let len = 0;
  for (let i = 0; i < pts.length; i++) {
    tan.copy(pts[Math.min(pts.length - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize(); if (i) len += pts[i].distanceTo(pts[i - 1]);
    nrm.addScaledVector(tan, -nrm.dot(tan)); if (nrm.lengthSq() < 1e-6) nrm.set(0, 0, 1).addScaledVector(tan, -tan.z); nrm.normalize(); bin.crossVectors(tan, nrm);
    const ring = [];
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * 6.283185, ca = Math.cos(a), sa = Math.sin(a); let rr = rad[i];
      if (b.depth === 0) { const y = pts[i].y; rr *= 1 + 0.5 * Math.exp(-y / 0.3) + 0.1 * Math.sin(a * 3 + 1.3) * Math.exp(-y / 0.55) + 0.035 * Math.sin(a * 2 + y * 1.7); }      // root flare, a trunk that is not quite round
      const nx = nrm.x * ca + bin.x * sa, ny = nrm.y * ca + bin.y * sa, nz = nrm.z * ca + bin.z * sa;
      ring.push([pts[i].x + nx * rr, pts[i].y + ny * rr, pts[i].z + nz * rr, nx, ny, nz, (k / radial) * (b.depth === 0 ? 2 : 1), len / (b.depth === 0 ? 1.1 : 0.9)]);
    }
    rings.push(ring);
  }
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < radial; k++) { const a = rings[i][k], bb = rings[i][k + 1], c = rings[i + 1][k + 1], d = rings[i + 1][k]; for (const v of [a, bb, c, a, c, d]) { out.p.push(v[0], v[1], v[2]); out.n.push(v[3], v[4], v[5]); out.u.push(v[6], v[7]); } }
}

// leaf sprays: each a card folded along its midrib, shaded as part of one round crown
function cards(sk, every, scale, out, flat = false) {
  const side = V(0, 0, 0), nrm = V(0, 0, 0), q = new THREE.Quaternion(), v = V(0, 0, 0), sn = V(0, 0, 0);
  sk.sprays.forEach((s, idx) => {
    if (idx % every) return;
    const h = s.size * scale, w = h * 0.62, a = s.axis;
    side.set(1, 0, 0).addScaledVector(a, -a.x); if (side.lengthSq() < 1e-4) side.set(0, 0, 1).addScaledVector(a, -a.z); side.normalize().applyQuaternion(q.setFromAxisAngle(a, s.roll)); nrm.crossVectors(side, a).normalize();
    const u0 = (s.cell % 2) * 0.5 + 0.095, u1 = (s.cell % 2) * 0.5 + 0.405, um = (u0 + u1) / 2, v0 = ((s.cell / 2) | 0) * 0.5 + 0.004, v1 = v0 + 0.492, fold = w * 0.2;
    const P = (su, sv, lift) => [s.p.x + side.x * su * w * 0.5 + a.x * sv * h + nrm.x * lift, s.p.y + side.y * su * w * 0.5 + a.y * sv * h + nrm.y * lift, s.p.z + side.z * su * w * 0.5 + a.z * sv * h + nrm.z * lift];
    const quads = flat ? [[P(-1, 0, 0), P(1, 0, 0), P(1, 1, 0), P(-1, 1, 0), u0, u1]] : [[P(-1, 0, fold), P(0, 0, 0), P(0, 1, 0), P(-1, 1, fold), u0, um], [P(0, 0, 0), P(1, 0, fold), P(1, 1, fold), P(0, 1, 0), um, u1]];
    for (const [A, Bq, C, D, ua, ub] of quads) for (const [pt, uu, vv] of [[A, ua, v0], [Bq, ub, v0], [C, ub, v1], [A, ua, v0], [C, ub, v1], [D, ua, v1]]) {
      out.p.push(pt[0], pt[1], pt[2]); out.u.push(uu, vv);
      v.set(pt[0], pt[1], pt[2]).sub(sk.centre); const dist = v.length() / sk.R; sn.copy(v).normalize(); sn.y += 0.35; sn.normalize().multiplyScalar(0.72).addScaledVector(nrm, nrm.dot(sn) < 0 ? -0.28 : 0.28).normalize(); out.n.push(sn.x, sn.y, sn.z);
      const k = s.shade * (0.5 + 0.5 * sstep(0.25, 0.95, dist)) * (0.74 + 0.26 * sstep(-0.6, 0.5, v.y / sk.R)); out.c.push(k * (0.94 + s.hue * 0.12), k, k * (0.86 + s.hue * 0.1));
    }
  });
}
const geo = (o) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2)); if (o.c) g.setAttribute('color', new THREE.Float32BufferAttribute(o.c, 3)); return g; };

/** { hi, lo, far }, each { trunk, foliage } — the same tree at three levels of detail, about 8 m tall */
export function hdBroadleaf(seed = 23) {
  const sk = skeleton(seed), mk = () => ({ p: [], n: [], u: [], c: [] }), ht = mk(), lt = mk(), ft = mk(), hf = mk(), lf = mk(), ff = mk();
  for (const b of sk.B) { tube(b, [12, 8, 6, 4][b.depth], 1, ht); if (b.depth < 3) tube(b, [7, 5, 3][b.depth], b.depth ? 2 : 1, lt); if (b.depth < 2) tube(b, [5, 3][b.depth], b.depth ? 5 : 3, ft); }
  cards(sk, 1, 1, hf); cards(sk, 2, 1.38, lf); cards(sk, 4, 1.95, ff, true);
  delete ht.c; delete lt.c; delete ft.c;
  const K = 0.9, sc = (g) => g.scale(K, K, K);         // the crown about as wide as the simple tree's
  return { hi: { trunk: sc(geo(ht)), foliage: sc(geo(hf)) }, lo: { trunk: sc(geo(lt)), foliage: sc(geo(lf)) }, far: { trunk: sc(geo(ft)), foliage: sc(geo(ff)) }, height: (sk.centre.y + sk.R) * K };
}

/** the leaf-spray textures (or another set of the same three files, e.g. `bough`); resolves to { map, alphaMap, normalMap } or null if they are missing */
export function foliageMaps(aniso = 8, name = 'foliage') {
  const L = new THREE.TextureLoader(), one = (n, srgb) => new Promise((res, rej) => L.load(`/assets/tex/${name}_${n}.webp`, (t) => { t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; res(t); }, undefined, rej));
  return Promise.all([one('d', true), one('a', false), one('n', false)]).then(([map, alphaMap, normalMap]) => ({ map, alphaMap, normalMap })).catch(() => null);
}

/**
 * Instances at three levels of detail. list = [{ x, y, z, yaw }], parts = [{ hi, lo, far, mat, shadow, tint }] (geometries
 * and material per part), place(it, i, obj, colour) sets obj.scale and the instance colour. Trees within `range` of the
 * camera are drawn `hi` (at most maxNear of them), within `mid` they are `lo`, beyond that `far` and without a shadow:
 * an instanced mesh is never culled per instance, so every shadow-casting instance costs its triangles twice.
 */
export function lodInstances(group, list, parts, place, { range = 46, maxNear = 72, mid = 100 } = {}) {
  if (!list.length) return { update() {} };
  const d = new THREE.Object3D(), c = new THREE.Color(), N = list.length, M = [], C = [];
  list.forEach((it, i) => { d.position.set(it.x, it.y, it.z); d.rotation.set(0, it.yaw || 0, 0); d.scale.setScalar(1); c.setRGB(1, 1, 1); place(it, i, d, c); d.updateMatrix(); M.push(d.matrix.clone()); C.push(c.clone()); });
  const near = Math.min(N, maxNear), sets = parts.map((p) => {
    const mk = (g, n, shadow) => { const im = new THREE.InstancedMesh(g, p.mat, n); im.castShadow = shadow; im.receiveShadow = true; im.frustumCulled = false; if (p.tint) im.setColorAt(0, c.setRGB(1, 1, 1)); group.add(im); return im; };
    return { tiers: [mk(p.hi, near, !!p.shadow), mk(p.lo, N, !!p.shadow), mk(p.far || p.lo, N, false)], tint: !!p.tint };
  });
  const tier = new Uint8Array(N), dist = new Float32Array(N), last = V(1e9, 0, 1e9), count = [0, 0, 0]; let stamp = -1;
  const assign = (cam) => {
    const cand = [];
    for (let i = 0; i < N; i++) { const dx = list[i].x - cam.x, dz = list[i].z - cam.z; dist[i] = dx * dx + dz * dz; tier[i] = dist[i] < mid * mid ? 1 : 2; if (dist[i] < range * range) cand.push(i); }
    cand.sort((a, b) => dist[a] - dist[b]); for (let k = 0; k < Math.min(near, cand.length); k++) tier[cand[k]] = 0;
    for (const s of sets) {
      count[0] = count[1] = count[2] = 0;
      for (let i = 0; i < N; i++) { const t = tier[i], im = s.tiers[t], k = count[t]++; im.setMatrixAt(k, M[i]); if (s.tint) im.setColorAt(k, C[i]); }
      s.tiers.forEach((im, t) => { im.count = count[t]; im.instanceMatrix.needsUpdate = true; if (s.tint) im.instanceColor.needsUpdate = true; });
    }
  };
  assign(last);                                         // everything far until the first update
  return { update(camera, time = 0) { if (time >= stamp && time - stamp < 0.3) return; stamp = time; const p = camera.position; if (p.distanceToSquared(last) < 1) return; last.copy(p); assign(p); }, sets, count };
}

/**
 * Leaf material: gentle wind, both faces lit alike (a crown shades as a soft volume), scanned sprays once they have loaded.
 * o.name = texture set (default `foliage`), o.alphaTest, o.env = how much of the sky the leaves mirror (dark needles turn
 * blue-grey from below if it is high), o.boost = how much the coverage is raised per mip level, so that thin needles do
 * not thin out to nothing in the distance.
 */
export function leafMaterial(uTime, fallbackMap, aniso = 8, o = {}) {
  const m = new THREE.MeshStandardMaterial({ alphaTest: o.alphaTest ?? 0.38, side: THREE.DoubleSide, vertexColors: true, roughness: 0.92, envMapIntensity: o.env ?? 0.3, visible: false }), boost = o.boost || 0;
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  float ph = instanceMatrix[3][0] * 0.31 + instanceMatrix[3][2] * 0.17;
#else
  float ph = 0.0;
#endif
float sw = max(0.0, transformed.y - 1.4);
transformed.x += sin(uTime * 1.3 + ph + transformed.y * 0.45) * 0.02 * sw + sin(uTime * 3.1 + ph + transformed.x * 2.3 + transformed.z * 1.9) * 0.012 * min(sw, 1.0);
transformed.z += cos(uTime * 1.05 + ph * 1.3 + transformed.y * 0.3) * 0.015 * sw + cos(uTime * 2.7 + ph + transformed.x * 1.7 - transformed.z * 2.1) * 0.012 * min(sw, 1.0);`);
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', `float faceDirection = 1.0;
vec3 normal = normalize( vNormal );
#ifdef USE_NORMALMAP_TANGENTSPACE
  mat3 tbn = getTangentFrame( - vViewPosition, normal, vNormalMapUv );
#endif
vec3 nonPerturbedNormal = normal;`);
    if (boost) s.fragmentShader = s.fragmentShader.replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
#ifdef USE_ALPHAMAP
  { vec2 tsz = vec2( textureSize( alphaMap, 0 ) ); vec2 ddx = dFdx( vAlphaMapUv * tsz ), ddy = dFdy( vAlphaMapUv * tsz ); diffuseColor.a *= 1.0 + max( 0.0, 0.5 * log2( max( dot( ddx, ddx ), dot( ddy, ddy ) ) ) ) * ${boost.toFixed(3)}; }
#endif`);
  };
  foliageMaps(aniso, o.name).then((t) => { if (t) { m.map = t.map; m.alphaMap = t.alphaMap; m.normalMap = t.normalMap; m.normalScale.set(0.7, 0.7); } else m.map = fallbackMap; m.visible = true; m.needsUpdate = true; });
  return m;
}

/** the conifer's far version: only the upright branch cards of scenery.js's pine (every second card of its 168, plus the three at the tip) */
export function pineFar(foliage, cards = 168) {
  const src = foliage.index.array, idx = [];
  for (let k = 1; k < cards; k += 2) for (let i = 0; i < 12; i++) idx.push(src[k * 12 + i]);
  for (let i = cards * 12; i < src.length; i++) idx.push(src[i]);
  const g = foliage.clone(); g.setIndex(idx);
  return g;
}

/** a conifer trunk H tall with a root flare, bark mapped a metre to the tile */
export function pineTrunk(H = 10.2) {
  const g = new THREE.CylinderGeometry(0.05, 0.28, H, 10, 8).translate(0, H / 2, 0), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (Math.abs(n.getY(i)) < 0.9) { const k = 1 + 0.5 * Math.pow(Math.max(0, 1 - y / 0.9), 2) + 0.05 * Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 3 + y); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); uv.setXY(i, uv.getX(i) * 2, y); } }
  g.computeVertexNormals();
  return g;
}
