// Cargo stacks under tarpaulin, each modelled at its real size (the simple version is one rounded box scaled per pile):
// canvas that hangs in pleats from a lumpy top, pinched where it is roped down, a rope round the girth, baulks of dunnage
// underneath. The shape stays inside the pile's collision box apart from a few centimetres of pleat.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, sstep } from './build.js';
import { boxUV } from './facades.js';
import { applySet } from './pbr.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const bell = (d, w) => Math.exp(-(d * d) / (w * w));
const rope = (kit, pts, closed = false, r = 0.011, k = 1) => kit.add('rope', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p)), closed, 'centripetal'), Math.round(pts.length * k), r, 4, closed));

/** one pile about the origin: w along x, l along z, h high. Returns { tarp, rope, wood } geometries */
function pile(w, l, h, seed) {
  const kit = new Kit(), hx = w / 2, hz = l / 2, R = 0.13, CN = 5;
  const nx = Math.max(4, Math.round(w / 0.2)), nz = Math.max(4, Math.round(l / 0.2));
  // one ring of the tarpaulin, `inset` inside the pile's outline; every ring has the same points in the same order
  const ring = (inset) => {
    const ax = Math.max(0.002, hx - inset), az = Math.max(0.002, hz - inset), r = Math.min(Math.max(0.02, R - inset * 0.4), ax, az), cx = ax - r, cz = az - r, out = [];
    const side = (n, f) => { for (let k = 0; k < n; k++) out.push(f(k / n)); };
    const corner = (sx, sz, a0) => side(CN, (t) => { const a = a0 + t * Math.PI * 0.5; return { x: sx * cx + Math.cos(a) * r, z: sz * cz + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a), c: Math.sin(t * Math.PI) }; });
    side(nz, (t) => ({ x: ax, z: -cz + 2 * cz * t, nx: 1, nz: 0, c: 0 })); corner(1, 1, 0);
    side(nx, (t) => ({ x: cx - 2 * cx * t, z: az, nx: 0, nz: 1, c: 0 })); corner(-1, 1, Math.PI * 0.5);
    side(nz, (t) => ({ x: -ax, z: cz - 2 * cz * t, nx: -1, nz: 0, c: 0 })); corner(-1, -1, Math.PI);
    side(nx, (t) => ({ x: -cx + 2 * cx * t, z: -az, nx: 0, nz: -1, c: 0 })); corner(1, -1, Math.PI * 1.5);
    return out;
  };
  const base = ring(0), N = base.length, S = [0]; for (let k = 1; k <= N; k++) { const a = base[k - 1], b = base[k % N]; S.push(S[k - 1] + Math.hypot(b.x - a.x, b.z - a.z)); }
  const per = S[N], ph = [0, 1, 2, 3].map((i) => hash(seed * 7.3 + i) * 6.283), nw = [0.42, 0.67, 0.29].map((lam) => Math.max(3, Math.round(per / lam)));
  // pleats: only ever outwards, deeper towards the hem and at the corners where the sheet is gathered
  const pleat = (k) => { const s = (S[k] / per) * 6.283, f = 0.5 + 0.5 * (Math.sin(s * nw[0] + ph[0]) * 0.5 + Math.sin(s * nw[1] + ph[1]) * 0.32 + Math.sin(s * nw[2] + ph[2]) * 0.18); return 0.012 + 0.05 * Math.pow(f, 1.6) + 0.045 * base[k].c; };
  // where the ropes cross: lines of constant z over the top and down the long sides, one line of constant x lengthways, one round the girth
  const zr = l < 2 ? [0] : l > 4.2 ? [-l / 3, 0, l / 3] : [-l / 4, l / 4], yg = Math.min(h * 0.6, 1.0);
  const pinch = (p) => Math.max(...zr.map((z) => (Math.abs(p.nx) > 0.5 ? bell(p.z - z, 0.11) : 0)), Math.abs(p.nz) > 0.5 ? bell(p.x, 0.11) : 0);
  // the top: bales show through as rounded lumps, sagging a little between them; pulled down under the ropes
  const bw = w / Math.max(1, Math.round(w / 1.0)), bl = l / Math.max(1, Math.round(l / 1.15));
  const topY = (x, z, inset) => {
    const lump = Math.pow(Math.abs(Math.sin((Math.PI * (x + hx)) / bw) * Math.sin((Math.PI * (z + hz)) / bl)), 0.38), sag = Math.sin(x * 2.3 + ph[3]) * Math.sin(z * 1.7 + ph[1]) * 0.018;
    const tie = Math.max(...zr.map((zz) => bell(z - zz, 0.1)), bell(x, 0.1));
    return h + sstep(0.14, 0.5, inset) * (0.06 * lump + sag - 0.045) - 0.022 * tie * sstep(0.08, 0.3, inset);
  };
  // rows from the hem up to the shoulder: [height, inset, how much of the pleat]
  const ys = [0.06, 0.16, 0.32, yg - 0.11, yg, yg + 0.11, (yg + h) / 2, h - 0.22, h - 0.09, h - 0.025, h].sort((a, b) => a - b).filter((y, i, a) => y > 0.05 && y <= h && (i === 0 || y - a[i - 1] > 0.035));
  const insetAt = (y) => (y < 0.4 ? -0.05 * (1 - y / 0.4) : y > h - 0.1 ? 0.14 * Math.pow((y - (h - 0.1)) / 0.1, 2) : 0) + 0.02 * bell(y - yg, 0.07);
  const ampAt = (y) => (1 - sstep(0.1, h - 0.12, y) * 0.8) * (1 - bell(y - yg, 0.1)) * sstep(h, h - 0.2, y);
  const rows = [];
  for (const y of ys) { const rg = ring(insetAt(y)), a = ampAt(y); rows.push(rg.map((p, k) => { const d = a * pleat(k) * (1 - pinch(p)) - 0.024 * pinch(p) * sstep(h, h - 0.15, y); return V(p.x + p.nx * d, y, p.z + p.nz * d); })); }
  const m = Math.min(hx, hz);
  for (let inset = 0.3; ; inset += 0.24) { const last = inset >= m - 0.05, ii = last ? m - 0.002 : inset; rows.push(ring(ii).map((p) => V(p.x, topY(p.x, p.z, ii), p.z))); if (last) break; }
  kit.skin(rows, { key: 'tarp', closed: true, crease: 50 });
  // ropes: across at each tie line, one lengthways, one round the girth, with a knot where they meet
  const over = (along, c) => {
    const half = along === 'x' ? hx : hz, P = (a, y) => (along === 'x' ? [a, y, c] : [c, y, a]), pts = [];
    for (const y of [0.05, yg, h - 0.2]) pts.push(P(-(half - insetAt(y) - 0.012), y));
    pts.push(P(-(half - 0.05), h - 0.035));
    const n = Math.max(3, Math.round((2 * half - 0.5) / 0.22)); for (let k = 0; k <= n; k++) { const a = -(half - 0.25) + ((2 * half - 0.5) * k) / n; const x = along === 'x' ? a : c, z = along === 'x' ? c : a; pts.push(P(a, topY(x, z, Math.min(hx - Math.abs(x), hz - Math.abs(z))) + 0.012)); }
    pts.push(P(half - 0.05, h - 0.035));
    for (const y of [h - 0.2, yg, 0.05]) pts.push(P(half - insetAt(y) - 0.012, y));
    rope(kit, pts);
    for (const s of [-1, 1]) kit.add('rope', new THREE.IcosahedronGeometry(0.026, 0).translate(...P(s * (half - insetAt(yg)), yg)));
  };
  for (const z of zr) over('x', z); over('z', 0);
  { const rg = ring(insetAt(yg) - 0.01), pts = []; for (let k = 0; k < N; k++) if (rg[k].c > 0 || k % 3 === 0) pts.push([rg[k].x, yg, rg[k].z]); rope(kit, pts, true, 0.011, 2.5); }      // every corner point, or the rope cuts the corners and sinks into the canvas
  // dunnage: baulks across under the pile, their ends showing below the hem
  for (const z of zr.length > 1 ? [zr[0], zr[zr.length - 1]] : [-hz * 0.5, hz * 0.5]) kit.box('wood', w + 0.18, 0.09, 0.15, 0, 0.045, z);
  const G = kit.build();
  boxUV(G.tarp, 1.5); boxUV(G.wood, 2.5);
  return G;
}

/** all the piles of the map as merged meshes: [[geometry, material, castShadow], …] */
export function hdCargo(list, M, aniso = 8) {
  if (!list.length) return [];
  const parts = { tarp0: [], tarp1: [], tarp2: [], rope: [], wood: [] }, mx = new THREE.Matrix4(), e = new THREE.Euler();
  list.forEach((it, i) => {
    const G = pile(it.w, it.l, it.h, i * 3.7 + it.w * 11 + it.l);
    mx.makeRotationFromEuler(e.set(0, it.yaw || 0, 0)).setPosition(it.x, it.y, it.z);
    parts['tarp' + (i % 3)].push(G.tarp.applyMatrix4(mx)); parts.rope.push(G.rope.applyMatrix4(mx)); parts.wood.push(G.wood.applyMatrix4(mx));
  });
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, ...o }), out = [];
  [0x7f8563, 0x94835f, 0x777b70].forEach((tint, i) => {
    if (!parts['tarp' + i].length) return;
    const mat = std({ color: new THREE.Color(tint).multiplyScalar(0.7), side: THREE.DoubleSide }); applySet(mat, 1.5, ['linen', 0.6, tint, { ns: 0.8 }], aniso);
    out.push([mergeGeometries(parts['tarp' + i]), mat, true]);
  });
  out.push([mergeGeometries(parts.rope), std({ color: 0x9a8a66, roughness: 1 }), false]);
  out.push([mergeGeometries(parts.wood), M.planksDark || std({ color: 0x4a4034 }), true]);
  return out;
}
