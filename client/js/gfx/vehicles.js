// Static military hardware for set dressing: cargo truck, towed howitzer, farm cart. Bow / muzzle points -Z, origin on the ground.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const box = (sx, sy, sz, x, y, z) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
const rbox = (sx, sy, sz, x, y, z, r = 0.04) => new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(r, sx / 2.1, sy / 2.1, sz / 2.1)).translate(x, y, z);
const cylX = (r, l, x, y, z, seg = 16) => new THREE.CylinderGeometry(r, r, l, seg).rotateZ(Math.PI / 2).translate(x, y, z);
const cylY = (r0, r1, h, x, y, z, seg = 12) => new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y + h / 2, z);
const cylZ = (r0, r1, l, x, y, z, seg = 14) => new THREE.CylinderGeometry(r0, r1, l, seg).rotateX(Math.PI / 2).translate(x, y, z);
const strip = (g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; };
const merge = (list) => (list.length ? mergeGeometries(list.map(strip)) : null);
const side = (pts, width, bevel = 0.03) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: width, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 }).translate(0, 0, -width / 2).rotateY(Math.PI / 2);
const wheel = (dark, paint, r, w, x, y, z) => { dark.push(cylX(r, w, x, y, z, 18)); paint.push(cylX(r * 0.56, w + 0.02, x, y, z, 12), cylX(r * 0.2, w + 0.08, x, y, z, 8)); };

export function truckParts(wreck = false) {
  const paint = [], dark = [], canvas = [], glass = [], wood = [];
  for (const s of [-1, 1]) {
    dark.push(box(0.14, 0.22, 6.0, s * 0.5, 0.95, 0.1));
    wheel(dark, paint, 0.55, 0.36, s * 1.03, 0.55, -2.2); wheel(dark, paint, 0.55, 0.36, s * 1.03, 0.55, 1.3); if (!wreck || s < 0) wheel(dark, paint, 0.55, 0.36, s * 1.03, 0.55, 2.45);
    paint.push(box(0.5, 0.07, 1.25, s * 1.03, 1.2, -2.2), box(0.5, 0.3, 0.07, s * 1.03, 1.07, -2.84), box(0.5, 0.34, 0.07, s * 1.03, 1.05, -1.56));
    paint.push(cylZ(0.13, 0.13, 0.2, s * 0.98, 1.4, -2.92, 12)); glass.push(cylZ(0.105, 0.105, 0.02, s * 0.98, 1.4, -3.03, 12));
    glass.push(box(0.03, 0.46, 0.78, s * 1.14, 2.2, -1.3)); paint.push(box(0.26, 0.05, 0.9, s * 1.2, 0.86, -1.3), box(0.03, 0.2, 0.12, s * 1.3, 2.3, -1.92), box(0.2, 0.03, 0.03, s * 1.22, 2.3, -1.92));
    wood.push(box(0.06, 0.56, 4.1, s * 1.2, 1.62, 1.25));
    for (let i = 0; i < 5; i++) paint.push(box(0.07, 0.7, 0.08, s * 1.24, 1.6, -0.6 + i * 0.95));
  }
  paint.push(rbox(2.4, 0.24, 0.16, 0, 0.82, -3.22, 0.04), cylX(0.12, 0.8, 0, 0.98, -3.12, 10));
  paint.push(side([[2.0, 1.12], [3.05, 1.12], [3.1, 1.7], [2.0, 1.9]], 1.46, 0.04));
  paint.push(side([[0.72, 1.1], [2.0, 1.1], [2.0, 1.9], [1.72, 2.52], [0.72, 2.58]], 2.26, 0.05));
  dark.push(box(1.2, 0.48, 0.04, 0, 1.44, -3.12)); for (let i = 0; i < 7; i++) paint.push(box(0.05, 0.5, 0.05, -0.54 + i * 0.18, 1.44, -3.14));
  glass.push(box(1.96, 0.6, 0.03, 0, 0, 0).rotateX(-Math.atan2(0.28, 0.62)).translate(0, 2.2, -1.89));
  dark.push(cylY(0.05, 0.05, 1.7, 1.08, 1.0, -0.62, 8), cylX(0.26, 0.9, -0.98, 0.95, -0.2, 14));
  wood.push(box(2.4, 0.12, 4.1, 0, 1.28, 1.25), box(2.4, 0.9, 0.06, 0, 1.8, -0.78), box(2.4, 0.56, 0.06, 0, 1.62, 3.3));
  const hoop = (z) => new THREE.TorusGeometry(1.2, 0.03, 5, 12, Math.PI).scale(1, 0.92, 1).translate(0, 1.88, z);
  if (wreck) for (const z of [-0.6, 0.7, 2.0, 3.2]) dark.push(hoop(z));
  else {
    canvas.push(new THREE.CylinderGeometry(1.23, 1.23, 4.12, 12, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, 0.92, 1).translate(0, 1.88, 1.25));
    canvas.push(new THREE.CircleGeometry(1.23, 12, 0, Math.PI).scale(1, 0.92, 1).rotateY(Math.PI).translate(0, 1.88, -0.8));
    canvas.push(new THREE.CircleGeometry(1.23, 12, Math.PI * 0.55, Math.PI * 0.45).scale(1, 0.92, 1).translate(0, 1.88, 3.31), new THREE.CircleGeometry(1.23, 12, 0, Math.PI * 0.45).scale(1, 0.92, 1).translate(0, 1.88, 3.31));
  }
  return { paint: merge(paint), dark: merge(dark), canvas: merge(canvas), glass: merge(glass), wood: merge(wood) };
}

export function howitzerParts() {
  const paint = [], dark = [], steel = [];
  for (const s of [-1, 1]) {
    wheel(dark, paint, 0.6, 0.24, s * 1.0, 0.6, 0);
    paint.push(box(0.16, 0.2, 3.35, 0, 0, 1.675).rotateX(0.145).rotateY(s * 0.27).translate(s * 0.34, 0.62, 0.15), box(0.5, 0.42, 0.07, 0, 0, 3.32).rotateX(0.145).rotateY(s * 0.27).translate(s * 0.34, 0.62, 0.15));
    paint.push(box(0.86, 1.1, 0.04, s * 0.63, 1.48, -0.34).rotateX(0), box(0.86, 0.34, 0.04, 0, 0, 0).rotateX(0.7).translate(s * 0.63, 2.14, -0.24));
    steel.push(new THREE.TorusGeometry(0.12, 0.015, 5, 12).rotateY(Math.PI / 2).translate(s * 0.4, 1.05, 0.25));
  }
  paint.push(box(2.0, 0.16, 0.2, 0, 0.6, 0), rbox(0.72, 0.5, 0.95, 0, 0.97, 0.02, 0.05));
  const gun = [cylZ(0.075, 0.095, 3.4, 0, 0, -1.7, 14), cylZ(0.13, 0.13, 0.34, 0, 0, -3.5, 12), cylZ(0.14, 0.14, 0.06, 0, 0, -3.36, 12), cylZ(0.14, 0.14, 0.06, 0, 0, -3.62, 12), rbox(0.34, 0.38, 0.52, 0, 0, 0.36, 0.04),
    cylZ(0.055, 0.055, 1.4, 0, 0.17, -0.7, 10), cylZ(0.055, 0.055, 1.4, 0, -0.17, -0.7, 10), box(0.22, 0.12, 1.9, 0, -0.27, -0.7)];
  for (const g of gun) paint.push(g.rotateX(0.3).translate(0, 1.32, 0.1));
  dark.push(cylZ(0.06, 0.06, 0.02, 0, 0, -3.69, 10).rotateX(0.3).translate(0, 1.32, 0.1));
  return { paint: merge(paint), dark: merge(dark), steel: merge(steel) };
}

export function cartParts() {
  const wood = [], dark = [];
  wood.push(box(1.3, 0.08, 2.4, 0, 0.78, 0), box(1.3, 0.42, 0.06, 0, 1.02, -1.2), box(1.3, 0.42, 0.06, 0, 1.02, 1.2), box(1.5, 0.1, 0.1, 0, 0.66, 0.1));
  for (const s of [-1, 1]) {
    wood.push(box(0.06, 0.42, 2.4, s * 0.65, 1.02, 0), box(0.07, 0.07, 2.3, 0, 0, -1.15).rotateX(0.24).translate(s * 0.45, 0.74, -1.15));
    dark.push(new THREE.TorusGeometry(0.62, 0.045, 6, 20).rotateY(Math.PI / 2).translate(s * 0.8, 0.66, 0.1)); wood.push(cylX(0.09, 0.2, s * 0.8, 0.66, 0.1, 8));
    for (let i = 0; i < 4; i++) wood.push(box(0.05, 1.2, 0.05, 0, 0, 0).rotateX(i * 0.785).translate(s * 0.8, 0.66, 0.1));
  }
  return { wood: merge(wood), dark: merge(dark) };
}
