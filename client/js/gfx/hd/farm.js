// Hay and timber of the village, modelled instead of the plain cylinders: round bales that sag where they sit, with a
// wound end and four turns of twine; felled logs with knots, stubs of lopped branches and sawn ends; shattered trunks
// with a root flare and a splintered top; firewood with pale sawn ends; fence posts with weathered pointed tops.
// Each function returns { material key: geometry } for the instanced meshes that scenery.js already draws.
import * as THREE from 'three';
import { Kit } from './build.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), TAU = Math.PI * 2;

/**
 * Close a ring of points with a fan from `cen`, facing along n. The texture is laid flat on the cut (axes U and W through
 * the centre, `span` metres across), which is what a sawn end or the wound end of a bale needs. flat = faceted shading.
 */
function cap(kit, key, ring, cen, n, U, W, span, flat = false) {
  const pos = [], nor = [], uv = [], a0 = ring[0].clone().sub(cen), b0 = ring[1].clone().sub(cen), ccw = a0.cross(b0).dot(n) > 0;
  const put = (p) => { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); const d = p.clone().sub(cen); uv.push(0.5 + d.dot(U) / span, 0.5 + d.dot(W) / span); };
  for (let j = 0; j < ring.length; j++) { const a = ring[j], b = ring[(j + 1) % ring.length]; put(cen); if (ccw) { put(a); put(b); } else { put(b); put(a); } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (flat) g.computeVertexNormals();
  kit.add(key, g);
}

/** bark runs on: repeat the texture su times along the trunk and sv times round it */
const barkUV = (g, su, sv) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return g; };

/** round bale lying on its side, axis along x, sitting on y = 0: { hay, end, twine } */
export function hayParts() {
  const kit = new Kit(), seg = 28, H = 0.66, CY = 0.74;
  const prof = [[-H, 0.7], [-H + 0.012, 0.738], [-H + 0.05, 0.758], [-0.33, 0.766], [0, 0.756], [0.33, 0.767], [H - 0.05, 0.758], [H - 0.012, 0.738], [H, 0.7]];
  const pt = (x, r, a) => {
    const k = 1 + 0.012 * Math.sin(a * 5 + x * 6) + 0.009 * Math.sin(a * 9 - x * 11), z = Math.cos(a) * r * k; let y = Math.sin(a) * r * k;
    if (y < -0.69) y = -0.69 + (y + 0.69) * 0.2;            // the weight flattens the underside
    return V(x, CY + y, z);
  };
  const rows = prof.map(([x, r]) => Array.from({ length: seg }, (_, j) => pt(x, r, (j / seg) * TAU)));
  kit.skin(rows, { closed: true, key: 'hay', crease: 50 });
  for (const [row, s] of [[rows[0], -1], [rows[rows.length - 1], 1]]) cap(kit, 'end', row, V(row[0].x + s * 0.018, CY - 0.02, 0), V(s, 0, 0), V(0, 0, s), V(0, 1, 0), 1.5);
  for (const x of [-0.43, -0.145, 0.145, 0.43]) kit.tube('twine', Array.from({ length: seg }, (_, j) => pt(x, 0.771, (j / seg) * TAU).toArray()), 0.0055, 4, true);
  const out = kit.build(), uv = out.hay.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));      // the straw is wound round the bale: the texture's grain runs round it
  return out;
}

/** felled log, axis along z, radius 1, length 1 (the instance scales it): { bark, cut } */
export function logParts() {
  const kit = new Kit(), seg = 14, st = [-0.5, -0.4, -0.22, -0.03, 0.17, 0.37, 0.5];
  const rows = st.map((z, i) => Array.from({ length: seg }, (_, j) => {
    const a = (j / seg) * TAU, t = z + 0.5, r = (1 - 0.1 * t) * (1 + Math.sin(Math.PI * t) * (0.04 * Math.sin(a * 3 + i * 1.7) + 0.025 * Math.sin(a * 7 - i * 2.3)));
    return V(Math.cos(a) * r, -Math.sin(a) * r, z);
  }));
  kit.skin(rows, { closed: true, key: 'bark', crease: 60 });
  cap(kit, 'cut', rows[0], V(0, 0, -0.5), V(0, 0, -1), V(1, 0, 0), V(0, 1, 0), 2.04);
  cap(kit, 'cut', rows[rows.length - 1], V(0, 0, 0.5), V(0, 0, 1), V(1, 0, 0), V(0, 1, 0), 1.84);
  // lopped branches: the instance stretches z about fourteen times more than x and y, so the stubs are squeezed to match
  for (const [z, a, len] of [[-0.19, 0.95, 0.42], [0.24, 2.25, 0.3], [0.05, -0.5, 0.22]]) kit.at(0, 0, z, () => kit.with(new THREE.Matrix4().makeScale(1, 1, 0.07), () => {
    const c = Math.cos(a), s = Math.sin(a), e = 0.92 + len;
    kit.rod('bark', [c * 0.8, s * 0.8, 0], [c * e, s * e, 0], 0.25, 0.18, 7, false);
    kit.rod('cut', [c * e, s * e, 0], [c * (e + 0.004), s * (e + 0.004), 0], 0.18, 0.18, 7);
  }));
  const out = kit.build(); barkUV(out.bark, 4, 2);
  return out;
}

/** shattered trunk, about 1.2 m, standing on y = 0: { bark, cut } */
export function stumpParts() {
  const kit = new Kit(), seg = 12, st = [[-0.12, 0.34, 0.75], [0.03, 0.3, 0.5], [0.12, 0.25, 0.2], [0.3, 0.215, 0.04], [0.6, 0.19, 0], [0.86, 0.172, 0]];
  const ring = (y, r, fl, i) => Array.from({ length: seg }, (_, j) => { const a = (j / seg) * TAU, rr = r * (1 + fl * Math.max(0, Math.cos(a * 3 + 0.4)) ** 2 + 0.05 * Math.sin(a * 5 + i * 1.3)); return V(Math.cos(a) * rr, y, Math.sin(a) * rr); });
  const rows = st.map(([y, r, fl], i) => ring(y, r, fl, i)), JAG = [0.06, 0.34, 0.13, 0.42, 0.08, 0.24, 0.03, 0.3, 0.15, 0.38, 0.05, 0.2];
  rows.push(ring(0.9, 0.15, 0, 7).map((p, j) => p.setY(0.9 + JAG[j])));                       // the splintered rim
  kit.skin(rows, { closed: true, key: 'bark', crease: 48 });
  cap(kit, 'cut', rows[rows.length - 1], V(0.015, 0.84, -0.01), V(0, 1, 0), V(1, 0, 0), V(0, 0, 1), 0.36, true);
  kit.rod('bark', [0.14, 0.52, 0], [0.4, 0.7, 0.03], 0.055, 0.035, 6, false); kit.rod('cut', [0.4, 0.7, 0.03], [0.403, 0.702, 0.03], 0.035, 0.035, 6);
  kit.rod('bark', [-0.1, 0.72, 0.1], [-0.27, 0.9, 0.24], 0.045, 0.024, 6);
  const out = kit.build(); barkUV(out.bark, 1.5, 2);
  return out;
}

/** stacked firewood between two stakes, 2.3 m long: { bark, cut } */
export function woodpileParts() {
  const kit = new Kit();
  for (let k = 0; k < 4; k++) for (let i = 0; i < 9 - k; i++) {
    const r = 0.103 + ((i * 7 + k * 5) % 4) * 0.0055, len = 0.7 + ((i * 7 + k * 3) % 5) * 0.022, x = -1.0 + i * 0.245 + k * 0.122, y = 0.12 + k * 0.212, z = ((i * 5 + k) % 3) * 0.02 - 0.02;
    kit.add('bark', new THREE.CylinderGeometry(r, r, len, 8, 1, true).rotateX(Math.PI / 2).translate(x, y, z));
    for (const s of [-1, 1]) kit.add('cut', new THREE.CircleGeometry(r, 8).rotateY(s > 0 ? 0 : Math.PI).rotateZ(i * 0.9 + k).translate(x, y, z + (s * len) / 2));
  }
  for (const s of [-1, 1]) { kit.rod('bark', [s * 1.14, -0.05, 0], [s * 1.15, 1.12, 0], 0.04, 0.032, 6, false); kit.add('cut', new THREE.CircleGeometry(0.032, 6).rotateX(-Math.PI / 2).translate(s * 1.15, 1.12, 0)); }
  return kit.build();
}

/** fence post: square, tapering a little, with a pointed top; 0.25 m of it is in the ground */
export function fencePostGeo() {
  const kit = new Kit();
  kit.add('wood', new THREE.CylinderGeometry(0.072, 0.082, 1.5, 4, 1, true).rotateY(Math.PI / 4).translate(0, 0.5, 0));
  kit.add('wood', new THREE.ConeGeometry(0.072, 0.075, 4, 1, true).rotateY(Math.PI / 4).translate(0, 1.2875, 0));
  const g = kit.build().wood; g.computeVertexNormals();          // (not indexed: every face gets its own flat normal)
  return g;
}
