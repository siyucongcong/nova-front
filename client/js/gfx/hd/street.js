// The Bund's traffic, modelled properly: the green-and-cream tramcars of the Shanghai tramways and the rickshaws waiting
// at the kerb (the motor cars are in cars.js). Each is built once from the kit in build.js and drawn instanced.
// Local frame for all of them: +x forward, +y up, standing on y = 0.
import * as THREE from 'three';
import { Kit, wheel, lerp } from './build.js';
import { sedanParts, carMaterials, CAR_COLOURS } from './cars.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const RY = (a) => new THREE.Matrix4().makeRotationY(a);

// ------------------------------------------------------------------------------------------------ tramcar
// A single-deck bogie car: saloon with eight drop windows a side and longitudinal slatted benches, a vestibuled
// platform at each end with a curved dash and three-pane windscreen, canvas roof with a ventilator deck and a trolley pole.
const LS = 3.55, HW = 1.12, FL = 0.8, WY = 1.74, WT = 2.56, CT = 2.72, XP = LS + 0.95, XE = 5.32;
// half-width of the car's plan at x (the ends are rounded)
const planW = (x, w = HW, e = 2.5) => { const a = Math.abs(x); return a <= XP ? w : w * Math.pow(Math.max(0, 1 - Math.pow((a - XP) / (XE - XP), e)), 1 / e); };

export function tramParts() {
  const kit = new Kit();
  // ---- saloon sides: the rocker panel (curving in towards the sole bar), waist and rubbing rails, pillars, cant rail
  const rocker = [[0.985, 0.62], [1.03, 0.8], [1.085, 1.02], [1.112, 1.3], [HW, WY]];
  kit.mirror(() => {
    kit.skin([-LS, LS].map((x) => rocker.map(([z, y]) => V(x, y, z))), { key: 'green', inner: { key: 'lining', d: 0.04 } });
    kit.box('greenD', 2 * LS, 0.07, 0.035, 0, WY, HW + 0.012, 0.012); kit.box('greenD', 2 * LS, 0.045, 0.03, 0, 1.3, HW + 0.004, 0.01);
    for (let k = 0; k <= 8; k++) { const x = -LS + (k * 2 * LS) / 8, wide = k === 0 || k === 8; kit.box('cream', wide ? 0.13 : 0.075, WT - WY, 0.07, x + (k === 0 ? 0.065 : k === 8 ? -0.065 : 0), (WT + WY) / 2, HW - 0.035); }
    kit.box('cream', 2 * LS, 0.03, 0.045, 0, 2.3, HW - 0.035);                                         // transom under the top lights
    kit.box('cream', 2 * XP, CT - WT, 0.075, 0, (CT + WT) / 2, HW - 0.035);                            // cant rail, carried over the doorways
    kit.box('glass', 2 * LS - 0.1, WT - WY, 0.01, 0, (WT + WY) / 2, HW - 0.05);
    kit.box('iron', 2 * XP + 0.5, 0.16, 0.07, 0, 0.7, 0.95);                                           // sole bar
    // benches along the sides: slats on iron standards
    for (let s = 0; s < 4; s++) kit.box('wood', 2 * LS - 0.3, 0.028, 0.085, 0, 1.27, 0.99 - s * 0.1);
    for (let s = 0; s < 3; s++) kit.box('wood', 2 * LS - 0.3, 0.085, 0.024, 0, 1.4 + s * 0.11, 1.045 + s * 0.012);
    kit.box('lining', 2 * LS - 0.3, 0.42, 0.03, 0, 1.04, 0.66);
    for (let k = 0; k < 5; k++) kit.box('iron', 0.03, 0.44, 0.36, -LS + 0.35 + k * ((2 * LS - 0.7) / 4), 1.04, 0.84);
    kit.rod('brass', [-LS + 0.1, 2.46, 0.52], [LS - 0.1, 2.46, 0.52], 0.014, 0.014, 6);                // hand rail with straps
    for (let k = 0; k < 9; k++) kit.box('lining', 0.02, 0.2, 0.03, -LS + 0.5 + k * 0.76, 2.35, 0.52);
    // bulkhead cheeks either side of the saloon door, one at each end
    for (const sx of [-1, 1]) { kit.box('cream', 0.045, 2.7 - FL, 0.66, sx * LS, (2.7 + FL) / 2, 0.77); kit.box('glass', 0.012, 0.6, 0.4, sx * LS, 2.1, 0.74); }
  });
  for (const sx of [-1, 1]) kit.box('cream', 0.045, 0.28, 0.9, sx * LS, 2.58, 0);
  kit.box('floor', 2 * XE - 0.3, 0.06, 2 * HW - 0.1, 0, FL, 0);
  for (let k = 0; k < 9; k++) kit.box('lining', 0.035, 0.012, 1.2, -LS + 0.3 + k * 0.82, FL + 0.036, 0);        // floor slats down the gangway

  // ---- platforms: both ends alike
  for (const end of [0, Math.PI]) kit.with(RY(end), () => {
    const NP = 14, pts = []; for (let k = 0; k <= NP; k++) { const a = Math.PI / 2 - (k / NP) * Math.PI, c = Math.cos(a), s = Math.sin(a), e = 2.5; pts.push([XP + (XE - XP) * Math.pow(Math.abs(c), 2 / e), HW * Math.sign(s) * Math.pow(Math.abs(s), 2 / e)]); }
    // the dash: same rocker section swept round the nose
    kit.skin(pts.map(([x, z]) => rocker.map(([zz, y]) => V(XP + (x - XP) * (zz / HW), y, z * (zz / HW)))), { key: 'green', inner: { key: 'lining', d: 0.04 }, crease: 60 });
    kit.skin(pts.map(([x, z]) => [V(x, WY - 0.035, z), V(XP + (x - XP) * 1.02, WY - 0.035, z * 1.02), V(XP + (x - XP) * 1.02, WY + 0.035, z * 1.02), V(x, WY + 0.035, z)]), { key: 'greenD', crease: 60 });
    kit.skin(pts.map(([x, z]) => [V(x, WT, z), V(x, CT, z)]), { key: 'cream', inner: { key: 'cream', d: 0.06 }, crease: 60 });
    kit.skin(pts.map(([x, z]) => [V(XP + (x - XP) * 0.985, WY, z * 0.985), V(XP + (x - XP) * 0.985, WT, z * 0.985)]), { key: 'glass', crease: 60 });
    for (const k of [0, 3, 5, 9, 11, 14]) { const [x, z] = pts[k]; kit.rod('cream', [x, WY, z], [x, WT, z], 0.035, 0.035, 6, false); }
    // head lamp, fleet number plate, destination box under the canopy
    kit.latheX('iron', [[0.001, -0.1], [0.08, -0.07], [0.11, 0], [0.118, 0.02]], 16, XE + 0.03, 1.28, 0); kit.latheX('brass', [[0.118, 0.02], [0.122, 0.034], [0.105, 0.04]], 16, XE + 0.03, 1.28, 0); kit.latheX('lens', [[0.105, 0.036], [0.06, 0.05], [0.001, 0.055]], 16, XE + 0.03, 1.28, 0);
    kit.box('plate', 0.012, 0.16, 0.34, XE + 0.012, 0.98, 0); kit.box('dark', 0.16, 0.2, 0.84, XE - 0.22, CT + 0.2, 0); kit.box('blind', 0.012, 0.15, 0.76, XE - 0.135, CT + 0.2, 0);
    // buffer beam, coupler pocket, life guard under the nose
    kit.skin(pts.map(([x, z]) => [V(XP + (x - XP) * 0.99 + 0.02, 0.5, z * 0.93), V(XP + (x - XP) * 1.03 + 0.02, 0.52, z * 0.96), V(XP + (x - XP) * 1.03 + 0.02, 0.64, z * 0.96), V(XP + (x - XP) * 0.99 + 0.02, 0.66, z * 0.93)]), { key: 'iron', crease: 60 });
    kit.box('iron', 0.2, 0.1, 0.16, XE + 0.08, 0.5, 0); for (const z of [-0.6, 0, 0.6]) kit.rod('iron', [XE - 0.5, 0.16, z], [XE - 1.02, 0.3, z], 0.012, 0.012, 4);
    for (let s = 0; s < 6; s++) kit.box('iron', 0.06, 0.02, 1.36, XE - 0.52 - s * 0.09, 0.165 + s * 0.026, 0);
    // driver's place: controller, hand-brake column, a stool
    kit.box('iron', 0.26, 0.92, 0.3, XE - 0.52, FL + 0.49, 0.3, 0.03); kit.box('brass', 0.2, 0.03, 0.24, XE - 0.52, FL + 0.97, 0.3, 0.01); kit.rod('brass', [XE - 0.52, FL + 0.99, 0.3], [XE - 0.62, FL + 1.03, 0.2], 0.012, 0.012, 5);
    kit.rod('iron', [XE - 0.5, FL, -0.34], [XE - 0.5, FL + 1.0, -0.34], 0.022, 0.022, 6); kit.add('brass', new THREE.TorusGeometry(0.15, 0.014, 6, 16).rotateX(Math.PI / 2).translate(XE - 0.5, FL + 1.02, -0.34));
    kit.mirror(() => {
      // doorway: corner post, grab rails, step board on hangers, a folded lattice gate
      kit.box('cream', 0.075, WT - WY, 0.075, XP, (WT + WY) / 2, HW - 0.04);
      kit.rod('brass', [LS + 0.1, 1.0, HW + 0.01], [LS + 0.1, 2.3, HW + 0.01], 0.014, 0.014, 6); kit.rod('brass', [XP - 0.06, 1.0, HW + 0.01], [XP - 0.06, 2.3, HW + 0.01], 0.014, 0.014, 6);
      kit.box('iron', 0.86, 0.035, 0.26, LS + 0.5, 0.4, HW + 0.08); kit.box('iron', 0.03, 0.3, 0.03, LS + 0.12, 0.54, HW + 0.02); kit.box('iron', 0.03, 0.3, 0.03, LS + 0.88, 0.54, HW + 0.02);
      for (let s = 0; s < 4; s++) kit.box('iron', 0.012, 0.9, 0.012, XP - 0.1 - s * 0.03, FL + 0.5, HW - 0.03);
      kit.box('green', 0.07, WY - 0.62, 0.05, LS + 0.02, (WY + 0.62) / 2, HW - 0.03);
    });
  });

  // ---- roof: canvas over the whole car, rounded ends, with a raised ventilator deck and the trolley gear
  const RW = HW + 0.07, rs = [], xs = [];
  for (let k = 0; k <= 34; k++) { const x = lerp(-XE - 0.1, XE + 0.1, k / 34); xs.push(x); }
  for (const x of xs) {
    const w = Math.max(0.06, planW(x * (XE / (XE + 0.1)), RW, 2.5)), rise = 0.37 * Math.pow(w / RW, 0.6), row = [V(x, CT - 0.05, w - 0.012)];
    for (let j = 0; j <= 12; j++) { const b = (j / 12) * Math.PI; row.push(V(x, CT + 0.01 + rise * Math.pow(Math.sin(b), 0.85), w * Math.cos(b))); }
    row.push(V(x, CT - 0.05, -w + 0.012)); rs.push(row);
  }
  kit.skin(rs, { key: 'roof', capA: 'roof', capB: 'roof', crease: 50, inner: { key: 'ceil', d: 0.035 } });
  kit.box('roof', 2 * LS - 0.5, 0.2, 1.06, 0, 3.12, 0, 0.06); kit.box('dark', 2 * LS - 0.9, 0.06, 1.075, 0, 3.12, 0);
  for (const z of [-0.36, 0.36]) kit.box('wood', 2 * LS + 1.2, 0.022, 0.1, 0, 3.235, z);                                     // walking boards
  kit.box('iron', 0.62, 0.07, 0.42, 0.45, 3.28, 0, 0.02); kit.add('iron', new THREE.CylinderGeometry(0.1, 0.13, 0.12, 12).translate(0.45, 3.37, 0));
  kit.rod('iron', [0.45, 3.42, 0], [-3.85, 5.7, 0], 0.03, 0.02, 7); kit.rod('iron', [0.45, 3.4, 0.09], [-0.5, 3.92, 0.02], 0.014, 0.014, 5); kit.rod('iron', [0.45, 3.4, -0.09], [-0.5, 3.92, -0.02], 0.014, 0.014, 5);
  kit.add('brass', new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12).rotateX(Math.PI / 2).translate(-3.9, 5.73, 0)); kit.rod('dark', [-3.82, 5.66, 0], [-XE + 0.2, CT + 0.05, 0.3], 0.006, 0.006, 4, false);

  // ---- two bogies: side frames, axle boxes, springs, flanged wheels; equipment boxes between them
  for (const bx of [-2.75, 2.75]) kit.at(bx, 0, 0, () => {
    for (const ax of [-0.72, 0.72]) {
      kit.rod('steel', [ax, 0.4, -0.86], [ax, 0.4, 0.86], 0.045, 0.045, 8);
      for (const s of [-1, 1]) kit.at(ax, 0.4, s * 0.72, () => { kit.latheZ('steel', [[0.4, -0.05], [0.4, 0.05]], 20); for (const f of [-1, 1]) kit.latheZ('steel', f > 0 ? [[0.4, 0.05], [0.3, 0.035], [0.12, 0.06], [0.001, 0.06]] : [[0.001, -0.06], [0.12, -0.06], [0.3, -0.035], [0.4, -0.05]], 20); kit.latheZ('steel', s > 0 ? [[0.4, -0.05], [0.435, -0.065], [0.435, -0.08], [0.39, -0.08]] : [[0.39, 0.08], [0.435, 0.08], [0.435, 0.065], [0.4, 0.05]], 20); });
    }
    kit.mirror(() => {
      kit.box('iron', 2.1, 0.1, 0.05, 0, 0.6, 0.9); kit.box('iron', 1.0, 0.08, 0.05, 0, 0.3, 0.9); kit.rod('iron', [-0.5, 0.3, 0.9], [-0.9, 0.6, 0.9], 0.03, 0.03, 5); kit.rod('iron', [0.5, 0.3, 0.9], [0.9, 0.6, 0.9], 0.03, 0.03, 5);
      for (const ax of [-0.72, 0.72]) { kit.box('iron', 0.2, 0.22, 0.1, ax, 0.4, 0.92); kit.box('brass', 0.1, 0.1, 0.02, ax, 0.4, 0.975); for (let l = 0; l < 4; l++) kit.box('steel', 0.5 - l * 0.09, 0.018, 0.06, ax, 0.535 + l * 0.018, 0.92); }
      for (const cx of [-0.22, 0.22]) kit.add('steel', new THREE.CylinderGeometry(0.06, 0.06, 0.2, 8).translate(cx, 0.44, 0.9));
    });
    kit.box('iron', 0.9, 0.36, 0.9, 0, 0.42, 0, 0.06);                                                                    // motor
  });
  kit.box('iron', 1.5, 0.34, 0.6, 0, 0.42, 0.4, 0.03); kit.box('iron', 1.1, 0.3, 0.5, 0.1, 0.44, -0.45, 0.03); kit.add('iron', new THREE.CylinderGeometry(0.16, 0.16, 0.8, 12).rotateZ(Math.PI / 2).translate(-0.9, 0.44, -0.45));
  return kit.build();
}

export function tramMaterials(glass = carMaterials().glass) {
  const s = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, ...o });
  return {
    green: s({ color: 0x24543a, roughness: 0.42, metalness: 0.15, envMapIntensity: 0.9 }), greenD: s({ color: 0x163a27, roughness: 0.4, metalness: 0.15 }), cream: s({ color: 0xd8cfae, roughness: 0.5 }),
    glass, roof: s({ color: 0x6e7270, roughness: 0.92 }), ceil: s({ color: 0xcfc8ae, roughness: 0.8 }), lining: s({ color: 0x6b4a2c, roughness: 0.7 }), wood: s({ color: 0x8a6238, roughness: 0.6 }), floor: s({ color: 0x4a3a2a, roughness: 0.85 }),
    iron: s({ color: 0x1b1d1f, roughness: 0.65, metalness: 0.5 }), steel: s({ color: 0x4a4b4c, roughness: 0.45, metalness: 0.8 }), brass: s({ color: 0xb08a3a, roughness: 0.3, metalness: 1 }), dark: s({ color: 0x0c0d0e, roughness: 0.8 }),
    lens: s({ color: 0xdcdccf, roughness: 0.12, metalness: 0.2, envMapIntensity: 1.6, emissive: new THREE.Color(1, 0.86, 0.6), emissiveIntensity: 0 }), plate: s({ color: 0xe6e0cc, roughness: 0.6 }), blind: s({ color: 0xe9e2c8, roughness: 0.7, emissive: new THREE.Color(1, 0.9, 0.7), emissiveIntensity: 0 }),
  };
}

// ------------------------------------------------------------------------------------------------ rickshaw
// Wire wheels with thin rubber tyres, a lacquered tub on elliptic springs, buttoned cushions, the hood up, and the shafts
// resting on the ground (the whole body tips forward about the axle, as a parked rickshaw does).
export function rickshawParts() {
  const kit = new Kit(), R = 0.52, TILT = -0.335;
  // wheels stay upright; everything else tips about the axle
  for (const s of [-1, 1]) kit.at(0, R, s * 0.5, () => {
    kit.add('rubber', new THREE.TorusGeometry(R - 0.02, 0.02, 8, 36)); kit.add('rim', new THREE.TorusGeometry(R - 0.05, 0.014, 6, 36));
    kit.add('brass', new THREE.CylinderGeometry(0.035, 0.035, 0.13, 10).rotateX(Math.PI / 2)); for (const f of [-1, 1]) kit.add('brass', new THREE.CylinderGeometry(0.055, 0.055, 0.012, 12).rotateX(Math.PI / 2).translate(0, 0, f * 0.045));
    for (let k = 0; k < 28; k++) { const a = (k / 28) * Math.PI * 2, f = k % 2 ? 1 : -1, b = a + f * 0.22; kit.rod('spoke', [Math.cos(b) * 0.05, Math.sin(b) * 0.05, f * 0.045], [Math.cos(a) * (R - 0.055), Math.sin(a) * (R - 0.055), 0], 0.0035, 0.0035, 3, false); }
  });
  kit.rod('iron', [0, R, -0.5], [0, R, 0.5], 0.016, 0.016, 6);
  kit.with(new THREE.Matrix4().makeTranslation(0, R, 0).multiply(new THREE.Matrix4().makeRotationZ(TILT)).multiply(new THREE.Matrix4().makeTranslation(0, -R, 0)), () => {
    kit.mirror(() => {
      // mudguard over the wheel, elliptic spring, the shaft
      const g = []; for (let k = 0; k <= 14; k++) { const a = lerp(0.35, Math.PI - 0.2, k / 14), rr = R + 0.045; g.push([V(Math.cos(a) * rr, R + Math.sin(a) * rr, 0.44), V(Math.cos(a) * (rr + 0.012), R + Math.sin(a) * (rr + 0.012), 0.5), V(Math.cos(a) * rr, R + Math.sin(a) * rr, 0.56)]); }
      kit.skin(g, { key: 'black', crease: 60, flip: true, inner: { key: 'black', d: 0.006 } });
      kit.tube('iron', [[-0.34, R + 0.17, 0.4], [-0.17, R + 0.07, 0.4], [0, R + 0.035, 0.4], [0.17, R + 0.07, 0.4], [0.34, R + 0.17, 0.4]], 0.012, 5); kit.tube('iron', [[-0.34, R + 0.17, 0.4], [-0.17, R + 0.25, 0.4], [0, R + 0.28, 0.4], [0.17, R + 0.25, 0.4], [0.34, R + 0.17, 0.4]], 0.012, 5);
      kit.tube('shaft', [[-0.42, 0.8, 0.415], [0.5, 0.8, 0.415], [1.2, 0.8, 0.385], [1.8, 0.8, 0.34], [2.32, 0.8, 0.3]], 0.021, 7); kit.add('brass', new THREE.SphereGeometry(0.027, 8, 6).translate(2.33, 0.8, 0.3)); kit.add('brass', new THREE.CylinderGeometry(0.024, 0.024, 0.08, 8).rotateZ(Math.PI / 2).translate(0.62, 0.8, 0.415));
      // tub side: a panel that sweeps up from the footboard into the arm rest
      const side = []; for (let k = 0; k <= 12; k++) { const t = k / 12, x = lerp(0.72, -0.44, t), top = t < 0.3 ? lerp(0.86, 0.92, t / 0.3) : t < 0.55 ? lerp(0.92, 1.24, (t - 0.3) / 0.25) : lerp(1.24, 1.3, (t - 0.55) / 0.45); side.push([V(x, t < 0.4 ? lerp(0.78, 0.84, t / 0.4) : 0.84, 0.385), V(x, top - 0.03, 0.395), V(x, top, 0.38), V(x, top - 0.01, 0.355)]); }
      kit.skin(side, { key: 'black', crease: 50, flip: true, inner: { key: 'lining', d: 0.012 } });
        kit.tube('brass', side.map((row) => [row[2].x, row[2].y + 0.004, row[2].z]), 0.008, 5);                                  // beading along the top edge
      // side lamp on a bracket
      kit.rod('iron', [0.3, 0.98, 0.4], [0.3, 1.02, 0.47], 0.008, 0.008, 4); kit.box('black', 0.07, 0.1, 0.07, 0.3, 1.07, 0.47, 0.01); kit.box('lamp', 0.05, 0.06, 0.074, 0.31, 1.07, 0.47); kit.add('brass', new THREE.ConeGeometry(0.045, 0.04, 8).translate(0.3, 1.14, 0.47));
    });
    // floor, toe board, seat box, cushions, back
    kit.box('black', 1.2, 0.03, 0.78, 0.14, 0.82, 0); kit.box('mat', 0.5, 0.012, 0.66, 0.44, 0.842, 0); kit.box('black', 0.03, 0.12, 0.78, 0.735, 0.87, 0, 0.01);
    kit.box('black', 0.5, 0.24, 0.76, -0.2, 0.95, 0, 0.02); kit.box('cushion', 0.5, 0.11, 0.7, -0.19, 1.12, 0, 0.045);
    kit.at(-0.44, 1.36, 0, () => { kit.box('cushion', 0.1, 0.44, 0.7, 0.03, 0, 0, 0.045); kit.box('black', 0.03, 0.56, 0.78, -0.035, -0.02, 0, 0.012); }, 0, 0, 0.16);
    for (const z of [-0.2, 0, 0.2]) for (const y of [-0.1, 0.08]) kit.add('brass', new THREE.SphereGeometry(0.012, 6, 4).translate(-0.375 - y * 0.16, 1.37 + y, z));
    kit.rod('shaft', [2.31, 0.8, -0.3], [2.31, 0.8, 0.3], 0.019, 0.019, 7);                                                    // the puller's cross bar
    kit.box('iron', 0.04, 0.1, 0.84, 0.34, R + 0.19, 0); kit.box('iron', 0.04, 0.1, 0.84, -0.34, R + 0.19, 0);                 // spring hangers under the floor
    // hood, raised: canvas over four bows that fan from a pivot on each arm rest
    const piv = [-0.3, 1.27], rho = 0.6, bows = [162, 128, 96, 68].map((deg, b) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), rr = rho * (b === 0 ? 0.92 : 1), half = [[0.4, 0.02], [0.41, 0.42], [0.4, 0.78], [0.34, 0.93], [0.2, 1.0], [0, 1.0]]; const row = half.map(([z, r]) => V(piv[0] + c * rr * r, piv[1] + s * rr * r, z)); for (let k = half.length - 2; k >= 0; k--) row.push(V(piv[0] + c * rr * half[k][1], piv[1] + s * rr * half[k][1], -half[k][0])); return row; });
    const sag = []; for (let b = 0; b < bows.length; b++) { sag.push(bows[b]); if (b < bows.length - 1) sag.push(bows[b].map((p, k) => p.clone().lerp(bows[b + 1][k], 0.5).multiply(V(1, 1, 1)).add(V(0, -0.012 * Math.min(1, Math.abs(k - 5) < 5 ? 1 : 0), 0)))); }
    kit.skin(sag, { key: 'hood', crease: 70 });
    for (const row of bows) kit.tube('black', row.map((p) => [p.x, p.y, p.z]), 0.007, 4, false, 0.2);
    kit.skin([bows[0].map((p) => p.clone()), bows[0].map((p) => V(-0.5, Math.min(p.y, 1.16), p.z * 0.97))], { key: 'hood', crease: 70, flip: true });   // back curtain down to the seat back
  });
  return kit.build();
}

export function rickshawMaterials() {
  const s = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, ...o });
  return {
    black: s({ color: 0x0e0e10, roughness: 0.22, metalness: 0.3, envMapIntensity: 1.2 }), rubber: s({ color: 0x1a1a1b, roughness: 0.9 }), rim: s({ color: 0x7c1d16, roughness: 0.4, metalness: 0.2 }), spoke: s({ color: 0xa9adb0, roughness: 0.35, metalness: 1 }),
    brass: s({ color: 0xb08a3a, roughness: 0.3, metalness: 1 }), iron: s({ color: 0x1b1d1f, roughness: 0.6, metalness: 0.5 }), shaft: s({ color: 0x3a2416, roughness: 0.35, metalness: 0.05, envMapIntensity: 0.8 }),
    cushion: s({ color: 0xd9d2c0, roughness: 0.85 }), lining: s({ color: 0x5a1f1a, roughness: 0.8 }), mat: s({ color: 0x4d2a1f, roughness: 0.95 }), hood: s({ color: 0x23211f, roughness: 0.95, side: THREE.DoubleSide }),
    lamp: s({ color: 0xd8d2b8, roughness: 0.2, emissive: new THREE.Color(1, 0.8, 0.5), emissiveIntensity: 0 }),
  };
}

// ------------------------------------------------------------------------------------------------ into the scene
/**
 * Draw the detailed traffic. `inst` is city.js's instancing helper, P = world.props.
 * Returns the materials that should glow after dark as [material, intensity] pairs.
 */
export function hdStreet({ inst, P }) {
  const col = new THREE.Color(), night = [];
  // only the big shapes throw shadows: the trim, spokes and fittings would double the triangle count for nothing one can see
  const draw = (parts, mats, list, tintKeys, tint, cast) => { for (const key in parts) { const m = mats[key]; if (!m) continue; const im = inst(parts[key], m, list, tintKeys.includes(key) ? (it, i, mesh) => mesh.setColorAt(i, col.setRGB(...tint(it), THREE.SRGBColorSpace)) : null, cast.includes(key)); if (im && m.transparent) im.renderOrder = 3; } };
  const cm = carMaterials();
  draw(sedanParts(), cm, P.car, ['paint'], (it) => CAR_COLOURS[it.c % CAR_COLOURS.length], ['paint', 'rubber', 'dark']);
  const tm = tramMaterials(cm.glass);
  draw(tramParts(), tm, P.tram.map((t) => ({ ...t, roll: t.wreck ? 0.05 : 0 })), ['green', 'greenD', 'cream', 'roof', 'glass'], (it) => (it.wreck ? [0.42, 0.4, 0.37] : [1, 1, 1]), ['green', 'cream', 'roof', 'floor', 'steel']);
  night.push([tm.blind, 0.9]);
  const rm = rickshawMaterials();
  draw(rickshawParts(), rm, P.rickshaw, [], null, ['black', 'hood', 'rubber', 'cushion', 'shaft']);
  night.push([rm.lamp, 1.6]);
  return night;
}
