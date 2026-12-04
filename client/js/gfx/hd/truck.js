// The army's 2½-ton six-wheel cargo truck, modelled properly (the simple one in vehicles.js is what the low setting draws).
// Ladder frame on leaf springs, three axles with bar-tread tyres (twins at the back), crowned bonnet with louvres and a
// brush guard over the radiator, steel cab with a two-piece screen, wooden-staked cargo body with a tailgate, the tilt
// stretched over its bows. Same frame and same part names as truckParts(): bow towards -Z, standing on y = 0;
// parts paint / dark (rubber) / steel (frame; folded into dark for wrecks) / canvas / glass / wood.
import * as THREE from 'three';
import { Kit, wheel, lerp } from './build.js';
import { boxUV } from './facades.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function roadWheel(kit, r, w, side) {
  wheel(kit, r, w, { rim: r * 0.56, tyre: 'dark', disc: 'paint', capKey: 'paint', capR: 0.42, grooves: [], side, seg: 24 });
  for (let k = 0; k < 22; k++) { const a = (k / 22) * Math.PI * 2, odd = k % 2 ? 1 : -1; kit.at(Math.cos(a) * r, Math.sin(a) * r, odd * w * 0.2, () => kit.box('dark', 0.05, 0.085, w * 0.56, 0, 0, 0), 0, 0, a + odd * 0.0); }
  if (side) for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; kit.add('steel', new THREE.CylinderGeometry(0.018, 0.018, 0.03, 6).rotateX(Math.PI / 2).translate(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2, side * w * 0.36)); }
}

export function truckPartsHD(wreck = false) {
  const kit = new Kit(), ST = wreck ? 'dark' : 'steel';
  // built with +x forward, then turned so that the bow points to -Z
  kit.with(new THREE.Matrix4().makeRotationY(Math.PI / 2), () => {
    // ---- frame, springs, axles, drive line
    kit.mirror(() => {
      kit.box(ST, 6.3, 0.2, 0.08, -0.1, 0.95, 0.44); kit.box(ST, 6.3, 0.03, 0.14, -0.1, 1.05, 0.47); kit.box(ST, 6.3, 0.03, 0.14, -0.1, 0.85, 0.47);
      for (const [x, n] of [[2.2, 5], [-1.875, 6]]) for (let l = 0; l < n; l++) kit.box(ST, (x > 0 ? 1.3 : 1.6) - l * 0.2, 0.02, 0.07, x, 0.74 - l * 0.022, x > 0 ? 0.5 : 0.56);
      kit.box(ST, 0.08, 0.16, 0.1, 2.2, 0.66, 0.5); kit.box(ST, 0.1, 0.3, 0.12, -1.875, 0.74, 0.56);
    });
    for (const x of [2.9, 1.2, 0.2, -0.9, -3.0]) kit.box(ST, 0.1, 0.14, 0.9, x, 0.95, 0);
    for (const x of [2.2, -1.3, -2.45]) { kit.rod(ST, [x, 0.55, -0.95], [x, 0.55, 0.95], 0.065, 0.065, 8); kit.add(ST, new THREE.SphereGeometry(0.2, 12, 8).scale(1, 0.95, 1.15).translate(x, 0.55, x > 0 ? 0.25 : 0)); }
    kit.rod(ST, [2.0, 0.6, 0.25], [0.5, 0.78, 0.1], 0.035, 0.035, 6); kit.rod(ST, [0.3, 0.78, 0], [-2.3, 0.6, 0], 0.04, 0.04, 6); kit.box(ST, 0.5, 0.36, 0.4, 0.42, 0.8, 0.05, 0.05);
    kit.rod(ST, [1.9, 0.86, -0.6], [-3.1, 0.8, -0.62], 0.035, 0.035, 6); kit.rod(ST, [-2.9, 0.8, -0.62], [-3.2, 0.74, -0.62], 0.05, 0.05, 6);            // exhaust and silencer
    kit.add(ST, new THREE.CylinderGeometry(0.22, 0.22, 1.0, 14).rotateZ(Math.PI / 2).translate(-0.1, 0.84, 0.8)); for (const x of [-0.45, 0.25]) kit.box(ST, 0.04, 0.5, 0.04, x, 0.98, 0.8);   // fuel tank on its straps
    kit.box('paint', 0.7, 0.34, 0.36, -0.15, 0.82, -0.82, 0.03);                                                                                          // tool locker
    // ---- wheels: singles in front, twins on the two back axles
    const lost = wreck ? 1 : 0;
    for (const s of [-1, 1]) {
      kit.at(2.2, 0.55, s * 1.03, () => roadWheel(kit, 0.55, 0.3, s));
      for (const x of [-1.3, -2.45]) { if (lost && s > 0 && x < -2) continue; kit.at(x, 0.55, s * 1.12, () => roadWheel(kit, 0.55, 0.27, s)); kit.at(x, 0.55, s * 0.82, () => roadWheel(kit, 0.55, 0.27, s)); }
    }
    // ---- front wings, running boards, bumper, tow hooks, winch
    kit.mirror(() => {
      const wing = []; for (let k = 0; k <= 14; k++) { const a = lerp(-0.25, Math.PI * 0.86, k / 14), x = 2.2 + Math.cos(a) * 0.74, y = 0.56 + Math.sin(a) * 0.7 + (k > 10 ? -(k - 10) * 0.02 : 0); wing.push([V(x, y - 0.03, 0.66), V(x, y, 0.72), V(x, y + 0.005, 1.26), V(x, y - 0.035, 1.33), V(x, y - 0.09, 1.34)]); }
      kit.skin(wing, { key: 'paint', crease: 40, inner: { key: 'dark', d: 0.012 } });
      kit.box('paint', 1.25, 0.04, 0.42, 0.98, 0.72, 1.1); kit.box(ST, 1.2, 0.02, 0.36, 0.98, 0.745, 1.1); for (const x of [0.5, 1.45]) kit.box(ST, 0.04, 0.2, 0.5, x, 0.82, 0.85);
      kit.latheX('paint', [[0.001, -0.2], [0.07, -0.17], [0.12, -0.06], [0.13, 0.02]], 14, 2.86, 1.36, 0.92); kit.latheX('glass', [[0.12, 0.02], [0.08, 0.04], [0.001, 0.05]], 14, 2.86, 1.36, 0.92); kit.rod('paint', [2.8, 1.2, 0.92], [2.8, 1.02, 0.92], 0.02, 0.02, 5);
      kit.add('paint', new THREE.TorusGeometry(0.15, 0.012, 4, 12).rotateY(Math.PI / 2).translate(2.99, 1.36, 0.92)); kit.box('paint', 0.012, 0.3, 0.012, 2.99, 1.36, 0.92); kit.box('paint', 0.012, 0.012, 0.3, 2.99, 1.36, 0.92);   // lamp guard
      kit.add(ST, new THREE.TorusGeometry(0.07, 0.02, 5, 10).rotateX(Math.PI / 2).translate(3.34, 0.86, 0.72));
      kit.box('paint', 0.03, 0.26, 0.09, 1.92, 2.18, 1.3); kit.rod('paint', [1.95, 2.1, 1.14], [1.92, 2.14, 1.3], 0.012, 0.012, 4);                       // mirror
    });
    kit.box('paint', 0.14, 0.24, 2.44, 3.24, 0.84, 0, 0.03); kit.add(ST, new THREE.CylinderGeometry(0.13, 0.13, 0.82, 12).rotateX(Math.PI / 2).translate(3.06, 0.96, 0)); for (const z of [-0.43, 0.43]) kit.box(ST, 0.3, 0.3, 0.04, 3.06, 0.96, z);
    // ---- bonnet and radiator
    const hood = []; for (let k = 0; k <= 6; k++) { const t = k / 6, x = lerp(2.0, 3.06, t), w = lerp(0.74, 0.62, t * t), top = lerp(1.9, 1.74, t), sh = lerp(1.66, 1.56, t), row = [V(x, 1.1, w)]; row.push(V(x, sh - 0.1, w), V(x, sh, w - 0.03)); for (let a = 1; a <= 4; a++) { const th = (a / 5) * Math.PI * 0.5; row.push(V(x, sh + (top - sh) * Math.sin(th), (w - 0.03) * Math.cos(th))); } row.push(V(x, top, 0)); for (let j = row.length - 2; j >= 0; j--) row.push(V(x, row[j].y, -row[j].z)); hood.push(row); }
    kit.skin(hood, { key: 'paint', crease: 34, capB: 'paint' });
    kit.box('dark', 0.03, 0.5, 1.02, 3.075, 1.38, 0); for (let i = 0; i < 9; i++) kit.box('paint', 0.05, 0.6, 0.035, 3.11, 1.38, -0.5 + i * 0.125); for (const y of [1.1, 1.66]) kit.box('paint', 0.06, 0.05, 1.12, 3.11, y, 0); kit.box('paint', 0.05, 0.035, 1.06, 3.11, 1.38, 0);
    kit.mirror(() => { for (let i = 0; i < 7; i++) kit.at(2.3 + i * 0.09, 1.38, lerp(0.74, 0.64, Math.pow((0.3 + i * 0.09) / 1.06, 2)) + 0.004, () => kit.box('dark', 0.03, 0.26, 0.012, 0, 0, 0), -0.1); kit.box('paint', 1.0, 0.03, 0.03, 2.52, 1.9, 0.0); kit.box(ST, 0.05, 0.04, 0.06, 2.5, 1.6, 0.73); });
    // ---- cab: doors with drop glass, raked two-piece screen, crowned roof, seats and wheel inside
    kit.mirror(() => {
      kit.skin([[V(0.72, 1.06, 1.13), V(0.72, 1.86, 1.13)], [V(2.0, 1.06, 1.13), V(2.0, 1.86, 1.13)]], { key: 'paint', inner: { key: 'dark', d: 0.04 } });
      kit.box('paint', 0.1, 0.66, 0.07, 0.77, 2.18, 1.1); kit.box('paint', 1.02, 0.07, 0.07, 1.25, 2.51, 1.1); kit.at(1.84, 2.2, 1.1, () => kit.box('paint', 0.09, 0.7, 0.07, 0, 0, 0), 0, 0, 0.16);
      kit.box('glass', 0.9, 0.6, 0.012, 1.28, 2.17, 1.09); kit.box('dark', 0.014, 0.76, 0.014, 0.88, 1.47, 1.136); kit.box('dark', 0.014, 0.76, 0.014, 1.96, 1.47, 1.136); kit.box('dark', 1.1, 0.014, 0.014, 1.42, 1.09, 1.136);
      kit.box(ST, 0.12, 0.022, 0.03, 1.02, 1.62, 1.15); for (const y of [1.25, 1.7]) kit.box(ST, 0.03, 0.08, 0.02, 1.97, y, 1.14);
      kit.at(1.84, 2.2, 0.5, () => { kit.box('glass', 0.012, 0.6, 0.9, 0, 0, 0); kit.box('paint', 0.05, 0.68, 0.06, 0, 0, 0.5); kit.box('paint', 0.05, 0.05, 1.0, 0, 0.32, 0); kit.box('paint', 0.05, 0.05, 1.0, 0, -0.32, 0); kit.rod('dark', [0.03, -0.28, 0.1], [0.03, 0.1, -0.2], 0.008, 0.008, 4); }, 0, 0, 0.16);
      kit.box('dark', 0.5, 0.16, 0.9, 1.05, 1.5, 0.52, 0.05); kit.at(0.84, 1.86, 0.52, () => kit.box('dark', 0.12, 0.6, 0.9, 0, 0, 0, 0.05), 0, 0, 0.12);
    });
    kit.at(1.84, 2.2, 0, () => kit.box('paint', 0.05, 0.7, 0.07, 0, 0, 0), 0, 0, 0.16); kit.box('paint', 0.06, 1.52, 2.26, 0.75, 1.82, 0).box('glass', 0.014, 0.3, 0.7, 0.715, 2.2, 0).box('paint', 0.5, 0.3, 2.2, 1.98, 1.72, 0, 0.06).box('paint', 1.3, 0.05, 2.22, 1.36, 1.08, 0);
    const roof = []; for (let k = 0; k <= 5; k++) { const x = lerp(0.68, 1.78, k / 5), drop = k === 0 || k === 5 ? 0.035 : 0, row = []; for (let j = 0; j <= 8; j++) { const u = j / 8 * 2 - 1; row.push(V(x, 2.55 + 0.085 * (1 - u * u) - drop, -u * 1.17)); } roof.push(row); }
    kit.skin(roof, { key: 'paint', crease: 40, inner: { key: 'dark', d: 0.03 } }); kit.box('paint', 1.12, 0.04, 2.34, 1.23, 2.53, 0);
    kit.at(1.62, 1.92, -0.5, () => { kit.add('dark', new THREE.TorusGeometry(0.21, 0.016, 6, 20).rotateY(Math.PI / 2)); kit.rod('dark', [0, 0, 0], [0.34, -0.3, 0], 0.018, 0.018, 6); for (let a = 0; a < 3; a++) kit.rod('dark', [0, 0, 0], [0, Math.cos(a * 2.094) * 0.21, Math.sin(a * 2.094) * 0.21], 0.009, 0.009, 4); }, 0, 0, -0.5);
    // ---- cargo body: plank floor on bearers, staked side racks, front board, tailgate on chains, folded troop seats
    kit.box('wood', 4.12, 0.06, 2.42, -1.25, 1.28, 0); for (let i = 0; i < 6; i++) kit.box(ST, 0.08, 0.1, 2.3, 0.6 - i * 0.74, 1.2, 0); for (const z of [-0.47, 0.47]) kit.box('wood', 4.1, 0.08, 0.1, -1.25, 1.11, z);
    for (let i = 0; i < 8; i++) kit.box('dark', 4.1, 0.004, 0.012, -1.25, 1.312, -1.05 + i * 0.3);                                                          // gaps between the floor planks
    kit.mirror(() => {
      kit.box('paint', 4.12, 0.42, 0.05, -1.25, 1.52, 1.21); kit.box('paint', 4.14, 0.05, 0.08, -1.25, 1.74, 1.215); kit.box('paint', 4.14, 0.04, 0.07, -1.25, 1.32, 1.22);
      for (let s = 0; s < 3; s++) kit.box('wood', 4.1, 0.13, 0.03, -1.25, 1.87 + s * 0.2, 1.215);
      for (let i = 0; i < 6; i++) { const x = 0.72 - i * 0.79; kit.box('paint', 0.07, 1.14, 0.05, x, 1.85, 1.245); kit.box(ST, 0.1, 0.1, 0.06, x, 1.36, 1.25); }
      for (let s = 0; s < 3; s++) kit.box('wood', 3.9, 0.025, 0.09, -1.25, 1.7, 1.1 - s * 0.1); for (const x of [0.3, -1.25, -2.8]) kit.box(ST, 0.03, 0.4, 0.03, x, 1.5, 0.92);
      kit.rod(ST, [-3.3, 1.9, 1.16], [-3.52, 1.36, 1.1], 0.012, 0.012, 4); kit.box('paint', 0.05, 0.12, 0.08, -3.36, 1.02, 1.0, 0.015); kit.box('glass', 0.02, 0.07, 0.05, -3.39, 1.02, 1.0);
      kit.box('dark', 0.02, 0.5, 0.42, -3.1, 0.82, 1.0);                                                                                                  // mud flap
    });
    kit.box('paint', 0.05, 1.0, 2.42, 0.78, 1.8, 0); kit.box('paint', 0.07, 0.05, 2.46, 0.78, 2.32, 0);
    kit.at(-3.32, 1.3, 0, () => { kit.box('paint', 0.05, 0.56, 2.4, 0, 0.3, 0); for (const z of [-0.8, 0, 0.8]) kit.box('paint', 0.03, 0.56, 0.08, -0.035, 0.3, z); kit.box('paint', 0.07, 0.05, 2.42, 0, 0.6, 0); }, 0, 0, wreck ? 1.2 : 0);
    kit.box(ST, 0.1, 0.2, 1.9, -3.28, 0.95, 0); kit.add(ST, new THREE.TorusGeometry(0.06, 0.022, 5, 10, Math.PI * 1.5).rotateX(Math.PI / 2).translate(-3.4, 0.92, 0)); kit.box(ST, 0.14, 0.1, 0.1, -3.36, 0.92, 0);
    // ---- bows and the tilt (wrecks keep only the bows)
    const bowAt = (x, up = 0) => { const row = [V(x, 1.74, 1.285), V(x, 2.36 + up * 0.3, 1.285)]; for (let a = 1; a <= 7; a++) { const th = (a / 8) * Math.PI; row.push(V(x, 2.4 + up + Math.sin(th) * 0.62, Math.cos(th) * 1.285)); } row.push(V(x, 2.36 + up * 0.3, -1.285), V(x, 1.74, -1.285)); return row; };
    const XB = [0.76, -0.25, -1.26, -2.27, -3.28];
    for (const x of XB) kit.tube(wreck ? 'dark' : ST, bowAt(x, -0.02).map((p) => [p.x, p.y, p.z * 0.955]), 0.022, 5, false, 0.1);
    if (!wreck) {
      const rows = []; XB.forEach((x, i) => { rows.push(bowAt(x)); if (i < XB.length - 1) { const m = bowAt((x + XB[i + 1]) / 2, -0.035); m.forEach((p, j) => { if (j > 0 && j < m.length - 1) p.z *= 0.985; }); rows.push(m); } });
      kit.skin(rows, { key: 'canvas', crease: 60 });
      kit.skin([bowAt(0.76), bowAt(0.76).map((p) => V(0.74, 2.3, p.z * 0.02))], { key: 'canvas', crease: 80, flip: true });                                   // front end closed
      const back = bowAt(-3.28).slice(1, -1);                                                                                                            // rear: a valance under the last bow, a curtain tied back at each side
      kit.skin([back, back.map((p) => V(-3.3, 2.44, p.z * 0.97))], { key: 'canvas', crease: 80 });
      for (const s of [-1, 1]) kit.skin([[V(-3.29, 1.74, s * 1.285), V(-3.29, 2.44, s * 1.285)], [V(-3.35, 1.78, s * 1.0), V(-3.36, 2.44, s * 0.92)], [V(-3.38, 1.86, s * 0.82), V(-3.39, 2.44, s * 0.62)]], { key: 'canvas', crease: 80 });
      for (const x of XB) kit.mirror(() => { kit.rod('wood', [x - 0.06, 1.8, 1.29], [x - 0.02, 1.5, 1.27], 0.007, 0.007, 3, false); kit.rod('wood', [x + 0.06, 1.8, 1.29], [x + 0.02, 1.5, 1.27], 0.007, 0.007, 3, false); });   // lashings down to the rope hooks
    }
  });
  const out = kit.build();
  for (const k of ['paint', 'steel', 'canvas', 'wood']) if (out[k]) boxUV(out[k], k === 'canvas' ? 1.2 : 2);      // even texel density for the paint, plank and canvas textures
  for (const k of ['paint', 'dark', 'steel', 'canvas', 'glass', 'wood']) if (!out[k]) out[k] = null;
  return out;
}
