// What makes the lanes behind the Bund lived in (shared/lilong.js lays them out): the washing on bamboo poles overhead,
// the big glazed water vats, the black two-leaf doors of the shikumen houses and the plank kitchen doors, and the odds
// and ends that stand against the walls — a coal stove with its kettle, flower pots on a plank, a bamboo stool and a
// basin, a ladder, a wash tub and a night stool, a broom and a bucket, a bicycle.
//   world.props.pole (kind 'laundry'): { x, y, z, ax: the way the poles run, span: their length, n: how many, len: the stretch of lane they hang over }
//   world.props.vat: { x, y, z, yaw, s }            (these collide: shared/lilong.js)
//   world.deco: { k, x, y, z, yaw }                 k = skm / kdoor: origin on the wall face at the foot of the door, +z out of the wall;
//                                                   the rest: origin on the ground 0.28 m off the wall, +z away from it. Nothing of these collides.
// Light enough to be drawn on every quality setting. Colours are vertex colours: one material, one instanced mesh per kind.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '/shared/util.js';

const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const paint = (g, hex) => {
  const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
  const c = lin(hex), a = new Float32Array(n.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c[0]; a[i + 1] = c[1]; a[i + 2] = c[2]; }
  n.setAttribute('color', new THREE.BufferAttribute(a, 3)); return n;
};
const B = (hex, sx, sy, sz, x = 0, y = 0, z = 0) => paint(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z), hex);
const CY = (hex, r0, r1, h, x = 0, y = 0, z = 0, seg = 12, open = false) => paint(new THREE.CylinderGeometry(r1, r0, h, seg, 1, open).translate(x, y + h / 2, z), hex);
const UP = new THREE.Vector3(0, 1, 0), va = new THREE.Vector3(), vb = new THREE.Vector3(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
const rod = (hex, a, b, r = 0.012, seg = 6) => {
  va.set(...a); vb.set(...b); const d = vb.clone().sub(va), len = d.length();
  q.setFromUnitVectors(UP, d.normalize()); m4.compose(va.clone().add(vb).multiplyScalar(0.5), q, one);
  return paint(new THREE.CylinderGeometry(r, r, len, seg, 1, false).applyMatrix4(m4), hex);
};
const lathe = (hex, pts, seg = 16) => paint(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), hex);
const torus = (hex, R, r, x, y, z, rx = Math.PI / 2, seg = 16) => paint(new THREE.TorusGeometry(R, r, 6, seg).rotateX(rx).translate(x, y, z), hex);
const leaf = (hex, r, x, y, z, sy = 1) => paint(new THREE.IcosahedronGeometry(r, 1).scale(1, sy, 1).translate(x, y, z), hex);
const mg = (list) => mergeGeometries(list);

const BAMBOO = 0xb49a5a, IRON = 0x24272a, CLAY = 0x9a5a3c, GREEN = 0x3f6a34, WOOD = 0x7a5a3c, LACQUER = 0x15120f, BRASS = 0xa8843c;

// ---------------------------------------------------------------------------------------------- the models
function vatParts() {
  // a water vat: glazed earthenware, as high as a man's hip, a rolled rim; a split-bamboo lid lies half across the mouth
  const body = lathe(0x3b2a1c, [[0.001, 0.02], [0.27, 0.02], [0.31, 0.06], [0.42, 0.34], [0.46, 0.58], [0.43, 0.8], [0.38, 0.9], [0.4, 0.93], [0.405, 0.95], [0.38, 0.955], [0.35, 0.93], [0.37, 0.8], [0.4, 0.6], [0.36, 0.34], [0.26, 0.12], [0.001, 0.1]], 18);
  const band = [torus(0x5a4630, 0.455, 0.012, 0, 0.6, 0), torus(0x5a4630, 0.415, 0.01, 0, 0.36, 0)];
  const water = paint(new THREE.CircleGeometry(0.365, 18).rotateX(-Math.PI / 2).translate(0, 0.8, 0), 0x1c2a2a);
  const lid = []; for (let i = 0; i < 5; i++) lid.push(B(WOOD, 0.085, 0.022, 0.7 - Math.abs(i - 2) * 0.1, -0.22 + i * 0.09 - 0.13, 0.966, 0));
  lid.push(B(0x5e442c, 0.5, 0.03, 0.05, -0.175, 0.99, 0.12), B(0x5e442c, 0.5, 0.03, 0.05, -0.175, 0.99, -0.12));
  return mg([body, ...band, water, ...lid]);
}
function skmParts(low) {
  // two leaves of black lacquered timber, a raised field on each, brass rings, a timber sill between the stone jambs
  const g = [];
  for (const s of [-1, 1]) {
    g.push(B(LACQUER, 0.61, 2.5, 0.03, s * 0.31, 1.33, 0.077));
    for (const [y, h] of [[1.95, 0.9], [0.86, 1.05]]) g.push(B(0x1d1814, 0.43, h, 0.012, s * 0.31, y, 0.097));
    g.push(B(LACQUER, 0.04, 2.5, 0.02, s * 0.022, 1.33, 0.1));                                      // the meeting stiles
    g.push(paint(new THREE.CylinderGeometry(0.03, 0.03, 0.012, low ? 6 : 10).rotateX(Math.PI / 2).translate(s * 0.1, 1.33, 0.099), BRASS));
    if (!low) g.push(torus(BRASS, 0.05, 0.008, s * 0.1, 1.275, 0.118, 0, 14));
  }
  g.push(B(0x2a211a, 1.26, 0.1, 0.07, 0, 0.07, 0.085));                                             // the sill
  g.push(B(LACQUER, 1.26, 0.07, 0.035, 0, 2.565, 0.08));
  return mg(g);
}
function kdoorParts(low) {
  // a kitchen door: five boards under brown paint gone dull, two ledges showing through as nail lines, an iron latch
  const g = [];
  for (let i = 0; i < 5; i++) g.push(B(i % 2 ? 0x4a3526 : 0x443022, 0.166, 2.03, 0.022, -0.34 + i * 0.17, 1.045, 0.072));
  if (!low) for (const y of [0.45, 1.7]) for (let i = 0; i < 5; i++) g.push(B(IRON, 0.02, 0.02, 0.006, -0.34 + i * 0.17, y, 0.085));
  g.push(B(IRON, 0.16, 0.035, 0.012, 0.3, 1.08, 0.09), B(IRON, 0.03, 0.09, 0.02, 0.36, 1.08, 0.094), rod(IRON, [0.24, 1.02, 0.092], [0.24, 0.94, 0.092], 0.008));
  g.push(B(0x3a2a1e, 0.86, 0.06, 0.04, 0, 0.05, 0.08));
  return mg(g);
}
function stoveParts() {
  // a coal-briquette stove on the doorstep, the kettle on it, a few briquettes and the fan on the ground
  const g = [lathe(0xb3a488, [[0.001, 0], [0.15, 0], [0.17, 0.03], [0.18, 0.36], [0.165, 0.42], [0.12, 0.42], [0.11, 0.38], [0.001, 0.38]], 14)];
  g.push(torus(IRON, 0.181, 0.008, 0, 0.1, 0), torus(IRON, 0.183, 0.008, 0, 0.32, 0), B(0x151515, 0.09, 0.07, 0.02, 0, 0.09, 0.175));
  g.push(rod(IRON, [-0.19, 0.3, 0], [-0.19, 0.5, 0], 0.006), rod(IRON, [0.19, 0.3, 0], [0.19, 0.5, 0], 0.006), rod(IRON, [-0.19, 0.5, 0], [0.19, 0.5, 0], 0.006));
  g.push(lathe(0x6f7474, [[0.001, 0.42], [0.11, 0.42], [0.135, 0.46], [0.135, 0.55], [0.09, 0.6], [0.04, 0.61], [0.001, 0.615]], 14), CY(0x1c1c1c, 0.018, 0.018, 0.03, 0, 0.612, 0, 8));
  g.push(rod(0x6f7474, [0.12, 0.5, 0], [0.24, 0.585, 0], 0.014), torus(0x2a2a2a, 0.085, 0.007, 0, 0.62, 0, 0, 14));
  for (const [x, z] of [[0.36, -0.1], [0.44, 0.02], [0.33, 0.05]]) g.push(CY(0x1a1a1b, 0.055, 0.055, 0.075, x, 0, z, 10));
  g.push(CY(0x1a1a1b, 0.055, 0.055, 0.075, 0.385, 0.075, -0.02, 10));
  g.push(paint(new THREE.CircleGeometry(0.13, 12, 0.5, 2.2).rotateX(-Math.PI / 2 + 0.25).translate(-0.34, 0.03, 0.02), 0xa08d5c), rod(BAMBOO, [-0.34, 0.03, 0.02], [-0.34, 0.07, 0.2], 0.008));
  return mg(g);
}
function potsParts() {
  // flower pots on a plank across two stacks of bricks, a bigger one on the ground
  const g = [B(WOOD, 1.0, 0.035, 0.22, 0, 0.3, -0.1)];
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) g.push(B(i % 2 ? 0x8a4a38 : 0x7c4232, 0.22, 0.09, 0.11, s * 0.36, 0.045 + i * 0.094, -0.1 + (i % 2 ? 0.01 : -0.01)));
  const pot = (x, y, z, r, h) => g.push(lathe(CLAY, [[0.001, y], [r * 0.62, y], [r, y + h], [r * 1.08, y + h], [r * 1.08, y + h + 0.02], [r * 0.9, y + h + 0.02], [r * 0.86, y + h - 0.02], [0.001, y + h - 0.02]], 10).translate(x, 0, z));
  // an aspidistra, a pot of scallions, a geranium; a rubber plant in the big pot
  const blade = (x, y, z, h, lean, turn, hex) => g.push(paint(new THREE.PlaneGeometry(0.07, h, 1, 2).translate(0, h / 2, 0).rotateX(lean).rotateY(turn).translate(x, y, z), hex));
  pot(-0.32, 0.318, -0.1, 0.085, 0.14); for (let i = 0; i < 7; i++) blade(-0.32, 0.45, -0.1, 0.26 + (i % 3) * 0.05, 0.35 + (i % 2) * 0.25, i * 0.9, i % 2 ? 0x2f4f2a : 0x3a5a30);
  pot(0, 0.318, -0.1, 0.1, 0.16); for (let i = 0; i < 9; i++) g.push(rod(i % 2 ? 0x55783c : 0x4a6a34, [(i % 3 - 1) * 0.03, 0.47, -0.1 + ((i / 3) | 0) * 0.03 - 0.03], [(i % 3 - 1) * 0.07, 0.47 + 0.2 + (i % 4) * 0.03, -0.1 + ((i / 3) | 0) * 0.06 - 0.06], 0.006, 4));
  pot(0.32, 0.318, -0.1, 0.075, 0.12); g.push(leaf(0x466a36, 0.085, 0.32, 0.5, -0.1, 0.75), leaf(0x3c5c30, 0.06, 0.28, 0.53, -0.07, 0.8), leaf(0x9c3a32, 0.028, 0.3, 0.585, -0.07), leaf(0x9c3a32, 0.026, 0.36, 0.57, -0.12), leaf(0xa8443a, 0.024, 0.33, 0.6, -0.1));
  pot(0.72, 0, -0.04, 0.15, 0.24); g.push(rod(0x3a3222, [0.72, 0.24, -0.04], [0.73, 0.7, -0.05], 0.012, 5));
  for (let i = 0; i < 6; i++) { const a = i * 1.1, y = 0.36 + i * 0.07; g.push(paint(new THREE.SphereGeometry(0.1, 6, 4).scale(1, 0.12, 0.55).rotateZ(0.35).rotateY(a).translate(0.725 + Math.cos(a) * 0.09, y, -0.045 - Math.sin(a) * 0.09), i % 2 ? 0x27452a : 0x2f5030)); }
  return mg(g).translate(-0.18, 0, 0);
}
function stoolParts() {
  // a bamboo stool, an enamel basin tipped against the wall beside it, a small bamboo chair
  const g = [], leg = (x, z, h, ox = 0, oz = 0) => g.push(rod(BAMBOO, [ox + x, 0, oz + z], [ox + x * 0.9, h, oz + z * 0.9], 0.016));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(sx * 0.15, sz * 0.13, 0.3, -0.25, 0.02);
  g.push(B(0xc0a468, 0.34, 0.03, 0.3, -0.25, 0.31, 0.02)); for (const z of [-0.1, 0.14]) g.push(rod(BAMBOO, [-0.4, 0.14, z], [-0.1, 0.14, z], 0.01));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(sx * 0.16, sz * 0.14, sz < 0 ? 0.68 : 0.3, 0.32, 0);
  g.push(B(0xc0a468, 0.36, 0.03, 0.32, 0.32, 0.31, 0)); for (const y of [0.46, 0.58, 0.67]) g.push(rod(BAMBOO, [0.17, y, -0.13], [0.47, y, -0.13], 0.011));
  g.push(lathe(0xe6e4dc, [[0.001, 0], [0.13, 0], [0.2, 0.09], [0.21, 0.09], [0.205, 0.1], [0.19, 0.1], [0.125, 0.015], [0.001, 0.015]], 14).rotateX(1.25).translate(-0.62, 0.19, -0.2));
  g.push(torus(0xa83a32, 0.205, 0.006, 0, 0.095, 0, Math.PI / 2, 14).rotateX(1.25).translate(-0.62, 0.19, -0.2));
  return mg(g).translate(0.165, 0, 0);
}
function ladderParts() {
  // a bamboo ladder against the wall, a coil of rope hung on it
  const g = [], top = [0, 2.9, -0.26], foot = 0.3;
  for (const s of [-1, 1]) g.push(rod(BAMBOO, [s * 0.24, 0, foot], [s * 0.2, top[1], top[2]], 0.024, 7));
  for (let i = 1; i <= 8; i++) { const a = i / 9; g.push(rod(0xa58c50, [-0.24 + 0.04 * a, top[1] * a, foot + (top[2] - foot) * a], [0.24 - 0.04 * a, top[1] * a, foot + (top[2] - foot) * a], 0.014)); }
  g.push(torus(0x8a7a58, 0.12, 0.022, 0.1, 1.5, 0.06, 0.2, 12));
  return mg(g);
}
function tubParts() {
  // a wash tub with its board, the night stool beside it (red lacquer, a lid with a knob)
  const g = [lathe(0x8a6a48, [[0.001, 0.02], [0.27, 0.02], [0.33, 0.27], [0.345, 0.27], [0.345, 0.29], [0.31, 0.29], [0.26, 0.05], [0.001, 0.05]], 16)];
  g.push(torus(IRON, 0.29, 0.007, 0, 0.09, 0), torus(IRON, 0.325, 0.007, 0, 0.22, 0));
  const wb = [B(0x9a7a52, 0.3, 0.52, 0.025, 0, 0.26, 0)]; for (let i = 0; i < 7; i++) wb.push(B(0xb39566, 0.24, 0.018, 0.012, 0, 0.14 + i * 0.045, 0.018));
  g.push(mg(wb).rotateX(-0.42).translate(0.02, 0.07, -0.03));
  g.push(lathe(0x6e2a22, [[0.001, 0], [0.15, 0], [0.175, 0.16], [0.17, 0.3], [0.185, 0.31], [0.185, 0.33], [0.06, 0.345], [0.001, 0.345]], 14).translate(0.6, 0, -0.06), CY(0x4a1c18, 0.03, 0.022, 0.04, 0.6, 0.345, -0.06, 8));
  g.push(torus(BRASS, 0.176, 0.006, 0.6, 0.1, -0.06), torus(BRASS, 0.172, 0.006, 0.6, 0.26, -0.06));
  return mg(g).translate(-0.22, 0, 0);
}
function broomParts() {
  // a twig broom against the wall, a dustpan, a bucket with its handle down
  const g = [rod(BAMBOO, [-0.3, 0.3, 0.12], [-0.34, 1.5, -0.24], 0.014)];
  g.push(paint(new THREE.ConeGeometry(0.16, 0.5, 9).translate(0, -0.25, 0).rotateX(-0.29).translate(-0.3, 0.5, 0.06), 0x7a6338), torus(0x4a3a22, 0.03, 0.01, -0.3, 0.32, 0.115, 1.3, 8));
  g.push(B(0x4a4d4c, 0.3, 0.012, 0.26, -0.02, 0.012, 0.02), B(0x4a4d4c, 0.3, 0.09, 0.012, -0.02, 0.05, -0.11), B(0x4a4d4c, 0.012, 0.08, 0.26, -0.17, 0.045, 0.02), B(0x4a4d4c, 0.012, 0.08, 0.26, 0.13, 0.045, 0.02), rod(WOOD, [-0.02, 0.09, -0.11], [-0.02, 0.34, -0.24], 0.012));
  g.push(lathe(0x7f8686, [[0.001, 0], [0.11, 0], [0.14, 0.26], [0.146, 0.26], [0.146, 0.275], [0.13, 0.275], [0.102, 0.012], [0.001, 0.012]], 14).translate(0.42, 0, -0.04), torus(0x55595a, 0.142, 0.005, 0.42, 0.262, -0.04, 1.2, 14));
  return mg(g).translate(-0.1, 0, 0);
}
function bikeParts() {
  // a bicycle leant on the wall: black frame, mudguards, a carrier, a bell on the bar
  const g = [], R = 0.33, xr = -0.52, xf = 0.55, BLK = 0x121314, STEEL = 0x8f9496;
  for (const x of [xr, xf]) {
    g.push(torus(0x18181a, R, 0.017, x, R, 0, 0, 22), torus(STEEL, R - 0.022, 0.008, x, R, 0, 0, 22), paint(new THREE.CylinderGeometry(0.02, 0.02, 0.08, 8).rotateX(Math.PI / 2).translate(x, R, 0), STEEL));
    for (let a = 0; a < 8; a++) { const t = (a / 8) * Math.PI; g.push(rod(STEEL, [x - Math.cos(t) * (R - 0.03), R - Math.sin(t) * (R - 0.03), 0], [x + Math.cos(t) * (R - 0.03), R + Math.sin(t) * (R - 0.03), 0], 0.0035, 4)); }
    g.push(paint(new THREE.TorusGeometry(R + 0.03, 0.022, 4, 12, 2.2).rotateZ(x < 0 ? 0.55 : 0.75).translate(x, R, 0), BLK));
  }
  const bb = [-0.08, 0.3, 0], seat = [-0.24, 0.84, 0], head = [0.36, 0.86, 0], headLo = [0.4, 0.7, 0];
  g.push(rod(BLK, bb, seat, 0.016), rod(BLK, seat, head, 0.016), rod(BLK, bb, headLo, 0.018), rod(BLK, [xr, R, 0], bb, 0.012), rod(BLK, [xr, R, 0], [-0.22, 0.76, 0], 0.011), rod(BLK, head, [xf, R, 0], 0.014), rod(BLK, [0.33, 0.98, 0], headLo, 0.014));
  g.push(rod(STEEL, [0.33, 0.98, -0.21], [0.33, 0.98, 0.21], 0.011), rod(BLK, [0.33, 0.98, 0.21], [0.24, 0.97, 0.21], 0.015), rod(BLK, [0.33, 0.98, -0.21], [0.24, 0.97, -0.21], 0.015), leaf(STEEL, 0.028, 0.33, 1.005, 0.1, 0.7));
  g.push(paint(new THREE.SphereGeometry(0.11, 10, 6).scale(1.25, 0.32, 0.72).translate(-0.27, 0.9, 0), 0x3a2618), rod(BLK, seat, [-0.26, 0.88, 0], 0.012));
  g.push(B(BLK, 0.36, 0.012, 0.13, -0.56, 0.72, 0), rod(BLK, [-0.72, 0.72, 0.06], [xr, R, 0.03], 0.006), rod(BLK, [-0.72, 0.72, -0.06], [xr, R, -0.03], 0.006));
  g.push(paint(new THREE.CylinderGeometry(0.085, 0.085, 0.006, 14).rotateX(Math.PI / 2).translate(-0.08, 0.3, 0.045), STEEL), rod(BLK, [-0.08, 0.3, 0.05], [-0.08, 0.14, 0.09], 0.008), B(BLK, 0.09, 0.02, 0.05, -0.08, 0.13, 0.11));
  // (leant towards the wall: the saddle and the bar end rest against it)
  return mg(g).rotateX(-0.2).translate(0, 0.005, 0.15);
}

// ---------------------------------------------------------------------------------------------- the washing
const CLOTH = [0xe8e5da, 0xd9d6c8, 0x5a7392, 0x2f4466, 0x8f3f38, 0x74856a, 0xb9a98a, 0x9aa7b4, 0x3c4a44, 0xc9b6a2, 0xa77a82];
function laundry(lanes, rnd) {
  const poles = [], cloth = [];
  // one garment in pole space: u along the pole, v down from it; `sw` swings it out of the pole's plane
  const quad = (list, c, u0, u1, v0, v1, sw) => { const g = new THREE.PlaneGeometry(u1 - u0, v1 - v0).translate((u0 + u1) / 2, -(v0 + v1) / 2, 0); g.rotateX(sw); list.push(paint(g, c)); };
  for (const l of lanes) {
    const n = l.n || 4, span = l.span || 3.3, len = l.len ?? 12, alongX = (l.ax || 'x') === 'x';
    for (let i = 0; i < n; i++) {
      const off = n > 1 ? (i / (n - 1) - 0.5) * len + (rnd() - 0.5) * Math.min(0.8, len / n / 2) : 0, y = l.y + rnd() * (l.y < 4 ? 0.25 : 0.9), items = [];
      let u = -span / 2 + 0.25 + rnd() * 0.3;
      while (u < span / 2 - 0.5) {
        const c = CLOTH[(rnd() * CLOTH.length) | 0], sw = (rnd() - 0.5) * 0.24, kind = rnd();
        if (kind < 0.34 && u + 1.15 < span / 2 - 0.1) {            // a jacket, the pole run through both sleeves
          const w = 1.05 + rnd() * 0.15, bw = 0.46 + rnd() * 0.08, h = 0.62 + rnd() * 0.14;
          quad(items, c, u, u + w, 0, 0.17, sw); quad(items, c, u + (w - bw) / 2, u + (w + bw) / 2, 0.17, h, sw); u += w + 0.12;
        } else if (kind < 0.56) {                                   // trousers by one leg
          const lw = 0.21, h = 0.86 + rnd() * 0.12;
          quad(items, c, u, u + lw, 0, h, sw); quad(items, c, u + lw, u + lw + 0.2, 0, 0.2, sw); quad(items, c, u + lw + 0.02, u + 2 * lw + 0.04, 0.2, h * 0.94, sw + 0.12); u += 2 * lw + 0.18;
        } else if (kind < 0.76 && u + 1.0 < span / 2 - 0.1) {      // a sheet folded over the pole
          const w = 0.8 + rnd() * 0.4, h = 0.9 + rnd() * 0.35;
          quad(items, c, u, u + w, -0.015, h, 0.045); quad(items, c, u, u + w, -0.015, h * 0.82, -0.045); u += w + 0.14;
        } else { const w = 0.3 + rnd() * 0.16, h = 0.5 + rnd() * 0.25; quad(items, c, u, u + w, -0.01, h, sw); u += w + 0.1; }      // a towel, a vest
      }
      const pole = paint(new THREE.CylinderGeometry(0.02, 0.024, span + 0.16, 7).rotateZ(Math.PI / 2), BAMBOO);
      const place = (g) => { if (!alongX) g.rotateY(Math.PI / 2); return g.translate(l.x + (alongX ? 0 : off), y, l.z + (alongX ? off : 0)); };
      poles.push(place(pole)); for (const g of items) cloth.push(place(g.translate(0, -0.022, 0)));
    }
  }
  return { poles: poles.length ? mg(poles) : null, cloth: cloth.length ? mg(cloth) : null };
}

/**
 * @param world  the Bund world
 * @param inst   city.js's (geometry, material, list, fn, castShadow) → instanced mesh
 * @param add    city.js's (geometry, material, castShadow) → mesh
 * @param d      the Object3D `inst` places each instance with (scaled here per vat)
 */
export function hdLilong({ world, inst, add, d, low = false }) {      // low: the low quality setting draws the doors plainer and leaves the odds and ends out
  const P = world.props, deco = world.deco || [], rnd = mulberry32(1951);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05 });
  const glazed = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.05 });
  const lacquer = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.1 });
  const wash = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  const leafy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });      // (flat leaves are seen from both sides)
  const count = {};
  if ((P.vat || []).length) inst(vatParts(), glazed, P.vat, (it) => d.scale.setScalar(it.s || 1), true);
  const MODELS = { skm: [skmParts, lacquer, false], kdoor: [kdoorParts, mat, false], stove: [stoveParts, mat, true], pots: [potsParts, leafy, true], stool: [stoolParts, mat, true], ladder: [ladderParts, mat, true], tub: [tubParts, mat, true], broom: [broomParts, mat, true], bike: [bikeParts, mat, true] };
  for (const k in MODELS) {
    const list = deco.filter((o) => o.k === k); count[k] = list.length;
    if (low && k !== 'skm' && k !== 'kdoor') continue;
    if (list.length) { const [make, m, shadow] = MODELS[k]; inst(make(low), m, list, null, shadow); }
  }
  const lanes = (P.pole || []).filter((p) => p.kind === 'laundry'), L = laundry(lanes, rnd);
  if (L.poles) add(L.poles, mat, false);
  if (L.cloth) add(L.cloth, wash, false);
  return { count: { ...count, vats: (P.vat || []).length, washing: lanes.length } };
}
