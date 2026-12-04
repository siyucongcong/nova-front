// Street furniture, modelled: cast-iron lamp posts with a swan neck and a pendant lantern (every map), and for the Bund the
// slatted benches on iron standards, the cigarette-and-newspaper kiosks, the quay's mooring bollards and the tramway's
// bracket poles. The simple versions are a pole with a box on an arm, six boards, a box with a lid, a cylinder with a ball.
// Local frames: standing on y = 0. Lamp post: the arm reaches out along +x. Bench: the back is at +z. Kiosk: the hatch
// faces +z. Tram pole: the brackets reach out along ±z.
import * as THREE from 'three';
import { Kit } from './build.js';
import { boxUV } from './facades.js';
import { applySet } from './pbr.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ------------------------------------------------------------------------------------------------ lamp post
// The light itself hangs 0.9 m out and 4 m up, where world.js puts the lamp of its simple post.
export function lampPostParts() {
  const kit = new Kit();
  kit.box('iron', 0.36, 0.07, 0.36, 0, 0.035, 0);
  kit.latheY('iron', [[0.165, 0.07], [0.165, 0.12], [0.15, 0.15], [0.13, 0.18], [0.125, 0.5], [0.14, 0.53], [0.14, 0.57], [0.115, 0.61], [0.09, 0.72], [0.078, 0.95], [0.092, 0.98], [0.092, 1.02], [0.07, 1.05],
    [0.052, 3.5], [0.066, 3.53], [0.066, 3.58], [0.048, 3.61], [0.04, 4.0], [0.05, 4.02], [0.05, 4.06], [0.026, 4.09]], 14);
  for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.283; kit.at(Math.cos(a) * 0.13, 0, Math.sin(a) * 0.13, () => kit.box('iron', 0.024, 0.3, 0.03, 0, 0.34, 0), -a); }      // ribs of the base
  kit.tube('iron', [[0, 4.04, 0], [0, 4.3, 0], [0.08, 4.55, 0], [0.3, 4.7, 0], [0.58, 4.66, 0], [0.8, 4.5, 0], [0.9, 4.3, 0], [0.9, 4.19, 0]], 0.021, 6);       // swan neck
  kit.tube('iron', [[0.03, 4.16, 0], [0.17, 4.24, 0], [0.3, 4.42, 0], [0.3, 4.6, 0], [0.2, 4.63, 0], [0.14, 4.54, 0], [0.19, 4.47, 0]], 0.011, 5);                // scroll in the crook
  kit.add('iron', new THREE.SphereGeometry(0.03, 8, 6).translate(0.19, 4.47, 0));
  // lantern: gallery, enamelled reflector (dark outside, white inside), opal globe
  const X = 0.9;
  kit.latheY('iron', [[0.06, 4.045], [0.06, 4.06], [0.045, 4.07], [0.045, 4.12], [0.03, 4.15], [0.021, 4.2]], 10, X, 0, 0);
  kit.latheY('iron', [[0.25, 3.925], [0.243, 3.94], [0.19, 3.985], [0.11, 4.025], [0.06, 4.045]], 18, X, 0, 0);
  kit.latheY('enamel', [[0.058, 4.04], [0.108, 4.02], [0.187, 3.98], [0.24, 3.936], [0.25, 3.925]], 18, X, 0, 0);
  kit.add('globe', new THREE.SphereGeometry(0.075, 12, 9).scale(1, 1.3, 1).translate(X, 3.95, 0));
  return kit.build();
}

// ------------------------------------------------------------------------------------------------ bench
export function benchParts() {
  const kit = new Kit(), SL = 1.74;
  for (const x of [-0.8, 0.8]) {      // cast-iron standards: front leg, back leg running up into the back, seat rail, arm rest curling down to the seat
    kit.tube('iron', [[x, 0.01, -0.25], [x, 0.2, -0.2], [x, 0.41, -0.22]], 0.02, 6);
    kit.tube('iron', [[x, 0.01, 0.27], [x, 0.22, 0.2], [x, 0.42, 0.19], [x, 0.66, 0.245], [x, 0.9, 0.3]], 0.02, 6);
    kit.rod('iron', [x, 0.405, -0.22], [x, 0.4, 0.19], 0.018, 0.018, 6);
    kit.tube('iron', [[x, 0.66, 0.245], [x, 0.69, 0.05], [x, 0.68, -0.16], [x, 0.62, -0.26], [x, 0.52, -0.27], [x, 0.42, -0.225]], 0.016, 6);
    for (const z of [-0.25, 0.27]) kit.add('iron', new THREE.CylinderGeometry(0.036, 0.042, 0.016, 8).translate(x, 0.008, z));
    kit.add('iron', new THREE.SphereGeometry(0.028, 8, 6).translate(x, 0.9, 0.3));
  }
  kit.rod('iron', [-0.8, 0.2, 0.2], [0.8, 0.2, 0.2], 0.011, 0.011, 5, false);                                            // stretcher
  [[-0.2, 0.437], [-0.115, 0.43], [-0.03, 0.426], [0.055, 0.428], [0.14, 0.434]].forEach(([z, y]) => kit.box('wood', SL, 0.024, 0.064, 0, y, z));
  for (const y of [0.55, 0.65, 0.75, 0.85]) kit.at(0, y, 0.19 + (y - 0.42) * 0.235 - 0.03, () => kit.box('wood', SL, 0.078, 0.022), 0, 0.235);
  const G = kit.build();
  // the boards of the scan run along u: grain along the slats, each slat within one board
  { const u = G.wood.attributes.uv.array, p = G.wood.attributes.position.array; for (let i = 0, k = 0; i < u.length; i += 2, k += 3) { u[i] = p[k]; u[i + 1] = (p[k + 1] + p[k + 2]) * 0.3; } }
  return G;
}

// ------------------------------------------------------------------------------------------------ mooring bollard
export function bollardParts() {
  const kit = new Kit();
  kit.latheY('iron', [[0.27, 0], [0.27, 0.035], [0.21, 0.06], [0.16, 0.12], [0.14, 0.26], [0.145, 0.38], [0.19, 0.47], [0.235, 0.52], [0.25, 0.57], [0.24, 0.62], [0.19, 0.67], [0.1, 0.7], [0, 0.71]], 16);
  for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283 + 0.5; kit.add('iron', new THREE.CylinderGeometry(0.02, 0.02, 0.022, 6).translate(Math.cos(a) * 0.238, 0.046, Math.sin(a) * 0.238)); }
  kit.rod('iron', [-0.25, 0.33, 0], [0.25, 0.33, 0], 0.032, 0.032, 8);                                                  // the horns a hawser is belayed round
  for (const s of [-1, 1]) kit.add('iron', new THREE.SphereGeometry(0.04, 8, 6).translate(s * 0.25, 0.33, 0));
  return kit.build();
}

// ------------------------------------------------------------------------------------------------ tramway bracket pole
// The contact wires hang 1.4 m to one side and 1.5 m to the other, 5.72 m up.
export function tramPoleParts() {
  const kit = new Kit();
  kit.latheY('iron', [[0.2, 0], [0.2, 0.06], [0.17, 0.09], [0.16, 0.6], [0.175, 0.63], [0.175, 0.68], [0.13, 0.74], [0.105, 0.8], [0.1, 3.2], [0.11, 3.22], [0.11, 3.3], [0.085, 3.33], [0.08, 5.3], [0.09, 5.32], [0.09, 5.4], [0.068, 5.43],
    [0.062, 6.5], [0.075, 6.52], [0.075, 6.56], [0.04, 6.6], [0.055, 6.66], [0.05, 6.72], [0, 6.78]], 12);
  for (const [s, zw] of [[-1, -1.4], [1, 1.5]]) {
    const L = 1.72, ya = (z) => 6.0 + 0.06 * (Math.abs(z) / L);
    kit.rod('iron', [0, 6.0, 0], [0, 6.06, s * L], 0.03, 0.022, 8);                                                     // bracket arm
    kit.add('iron', new THREE.SphereGeometry(0.034, 8, 6).translate(0, 6.06, s * L));
    kit.rod('iron', [0, 6.5, 0], [0, 6.075, s * (L - 0.08)], 0.008, 0.008, 5, false);                                    // tie rod
    kit.tube('iron', [[0, 5.5, s * 0.06], [0, 5.72, s * 0.24], [0, 5.9, s * 0.5], [0, 6.0, s * 0.8]], 0.012, 5);         // curved brace
    kit.latheY('porcelain', [[0.012, 5.83], [0.03, 5.85], [0.03, 5.875], [0.016, 5.885], [0.034, 5.9], [0.034, 5.93], [0.016, 5.94], [0.03, 5.955], [0.03, 5.98], [0.012, 6.0]], 8, 0, 0, zw);
    kit.rod('iron', [0, 5.99, zw], [0, ya(zw), zw], 0.009, 0.009, 5, false); kit.rod('iron', [0, 5.745, zw], [0, 5.84, zw], 0.007, 0.007, 5, false);
    kit.box('iron', 0.14, 0.028, 0.03, 0, 5.74, zw);                                                                     // the ear that grips the wire
  }
  return kit.build();
}

// ------------------------------------------------------------------------------------------------ kiosk
// 2.2 m by 2 m and 2.1 m to the eaves, like the box it replaces: framed and boarded, glazed either side of the hatch,
// a counter on brackets, hipped zinc roof with rolls and a finial, a name board, a striped blind on iron stays.
export function kioskParts() {
  const kit = new Kit(), HX = 1.1, HZ = 1.0;
  kit.box('frame', 2.32, 0.1, 2.12, 0, 0.05, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.box('frame', 0.1, 2.02, 0.1, sx * 1.05, 1.11, sz * 0.95);
  for (const [y, h] of [[0.16, 0.12], [0.98, 0.08], [2.06, 0.12]]) { for (const s of [-1, 1]) { kit.box('frame', 2.0, h, 0.08, 0, y, s * 0.96); kit.box('frame', 0.08, h, 1.8, s * 1.06, y, 0); } }
  // boarded panels: sides
  for (const s of [-1, 1]) { kit.box('panel', 0.03, 0.74, 1.8, s * 1.035, 0.59, 0); kit.box('panel', 0.03, 1.0, 1.8, s * 1.035, 1.52, 0); kit.box('frame', 0.05, 1.0, 0.07, s * 1.055, 1.52, 0); }
  // back: a door between two panels
  for (const s of [-1, 1]) { kit.box('panel', 0.62, 0.74, 0.03, s * 0.71, 0.59, -0.935); kit.box('panel', 0.62, 1.0, 0.03, s * 0.71, 1.52, -0.935); kit.box('frame', 0.06, 1.84, 0.08, s * 0.38, 1.12, -0.96); }
  kit.box('panel', 0.7, 1.78, 0.035, 0, 1.11, -0.95);
  for (const y of [0.3, 1.0, 1.92]) kit.box('frame', 0.7, 0.07, 0.02, 0, y, -0.975);
  kit.add('brass', new THREE.SphereGeometry(0.026, 8, 6).translate(0.27, 1.04, -0.995)); kit.rod('brass', [0.27, 1.04, -0.96], [0.27, 1.04, -0.99], 0.01, 0.01, 6);
  // front: boarded below, the hatch between two glazed lights above, top lights over a transom
  kit.box('panel', 2.0, 0.74, 0.03, 0, 0.59, 0.935);
  for (const s of [-1, 1]) {
    kit.box('frame', 0.06, 0.98, 0.07, s * 0.36, 1.51, 0.96);
    kit.box('glass', 0.62, 0.74, 0.008, s * 0.69, 1.39, 0.955);
    kit.box('frame', 0.02, 0.74, 0.03, s * 0.69, 1.39, 0.955); kit.box('frame', 0.62, 0.02, 0.03, s * 0.69, 1.39, 0.955);
  }
  kit.box('frame', 2.0, 0.04, 0.06, 0, 1.78, 0.96); kit.box('glass', 1.98, 0.2, 0.008, 0, 1.9, 0.955);
  for (const x of [-0.69, 0, 0.69]) kit.box('frame', 0.02, 0.2, 0.03, x, 1.9, 0.955);
  // inside: shelves of goods across the back of the hatch, a floor and a ceiling to it
  kit.add('goods', new THREE.PlaneGeometry(2.04, 0.98).translate(0, 1.51, 0.42));
  kit.box('inside', 2.04, 0.02, 0.5, 0, 1.01, 0.67); kit.box('inside', 2.04, 0.02, 0.5, 0, 2.01, 0.67);      // (they stop at the back of the front rails: their faces must not lie in one plane with the rails')
  // counter on iron brackets
  kit.box('counter', 2.1, 0.045, 0.36, 0, 1.0, 1.18);
  for (const s of [-1, 1]) { kit.rod('iron', [s * 0.8, 0.7, 0.96], [s * 0.8, 0.975, 1.3], 0.012, 0.012, 5); kit.rod('iron', [s * 0.8, 0.7, 0.96], [s * 0.8, 0.975, 0.96], 0.012, 0.012, 5); }
  // roof
  const EX = 1.36, EZ = 1.26, EY = 2.21, RX = 0.35, RY = 2.78, A = [-EX, EY, EZ], B = [EX, EY, EZ], C = [EX, EY, -EZ], D = [-EX, EY, -EZ], R0 = [-RX, RY, 0], R1 = [RX, RY, 0];
  const tris = [A, B, R1, A, R1, R0, C, D, R0, C, R0, R1, B, C, R1, D, A, R0], rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3)); rg.computeVertexNormals(); kit.add('roof', rg);
  kit.box('frame', 2 * EX - 0.02, 0.035, 2 * EZ - 0.02, 0, EY - 0.016, 0); kit.box('frame', 2 * EX - 0.06, 0.09, 2 * EZ - 0.06, 0, EY - 0.075, 0);
  for (const p of [A, B]) kit.rod('roof', p, p[0] < 0 ? R0 : R1, 0.022, 0.022, 6); for (const p of [C, D]) kit.rod('roof', p, p[0] < 0 ? R0 : R1, 0.022, 0.022, 6);
  kit.rod('roof', [-RX - 0.03, RY, 0], [RX + 0.03, RY, 0], 0.026, 0.026, 6);
  const hip = (t, sx, sz) => [sx * (EX - (EX - RX) * t), EY + (RY - EY) * t, sz * EZ * (1 - t)];
  for (const sz of [-1, 1]) for (const x of [-0.9, -0.45, 0, 0.45, 0.9]) kit.rod('roof', [x, EY + 0.004, sz * EZ], Math.abs(x) <= RX ? [x, RY, 0] : hip((EX - Math.abs(x)) / (EX - RX), Math.sign(x), sz), 0.011, 0.011, 5, false);   // standing seams
  for (const sx of [-1, 1]) for (const z of [-0.63, 0, 0.63]) kit.rod('roof', [sx * EX, EY + 0.004, z], hip(1 - Math.abs(z) / EZ, sx, Math.sign(z) || 1), 0.011, 0.011, 5, false);
  kit.latheY('roof', [[0.032, 2.78], [0.032, 2.84], [0.052, 2.86], [0.052, 2.9], [0.02, 2.93], [0.036, 2.97], [0, 3.02]], 8);
  // name board standing on the front eaves
  kit.box('frame', 1.9, 0.37, 0.04, 0, 2.42, 1.2);
  kit.add('sign', new THREE.PlaneGeometry(1.82, 0.3).translate(0, 2.42, 1.226));
  for (const s of [-1, 1]) kit.rod('iron', [s * 0.7, 2.58, 1.18], [s * 0.7, 2.46, 0.78], 0.008, 0.008, 5, false);
  // blind: twelve stripes with a scalloped valance, a front bar and two stays
  const BY0 = 2.07, BZ0 = 1.03, BY1 = 1.8, BZ1 = 1.95, BW = 1.2, NS = 12, sw = (2 * BW) / NS;
  for (let i = 0; i < NS; i++) {
    const x0 = -BW + i * sw, x1 = x0 + sw, key = i % 2 ? 'blindB' : 'blindA', g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x0, BY0, BZ0, x0, BY1, BZ1, x1, BY1, BZ1, x0, BY0, BZ0, x1, BY1, BZ1, x1, BY0, BZ0], 3)); g.computeVertexNormals(); kit.add(key, g);
    const sh = new THREE.Shape(); sh.moveTo(x0, 0); sh.lineTo(x1, 0); sh.lineTo(x1, -0.035); sh.absarc(x0 + sw / 2, -0.035, sw / 2, 0, Math.PI, true); sh.lineTo(x0, 0);
    kit.add(key, new THREE.ShapeGeometry(sh, 5).scale(1, 0.75, 1).translate(0, BY1, BZ1));
  }
  kit.rod('iron', [-BW, BY1, BZ1], [BW, BY1, BZ1], 0.011, 0.011, 5);
  for (const s of [-1, 1]) kit.rod('iron', [s * (BW - 0.02), BY1, BZ1], [s * 1.05, 1.42, 1.0], 0.008, 0.008, 5, false);
  const G = kit.build();
  for (const k of ['frame', 'panel', 'counter', 'inside']) boxUV(G[k], 1);
  { const u = G.panel.attributes.uv.array; for (let i = 0; i < u.length; i += 2) { const t = u[i]; u[i] = u[i + 1]; u[i + 1] = t; } }      // the boards stand upright
  boxUV(G.roof, 1); boxUV(G.blindA, 1); boxUV(G.blindB, 1);
  return G;
}

// the goods behind the glass and the name board, drawn once
function kioskTextures() {
  const r = rng(77), mk = (w, h, draw) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d')); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const goods = mk(1024, 512, (g) => {
    g.fillStyle = '#1d1712'; g.fillRect(0, 0, 1024, 512);
    const PAL = ['#9b2f25', '#e3d7b4', '#2f5d43', '#1f3355', '#d8b24a', '#c9c2b0', '#6d2a3a', '#3c6a78', '#b5652c'];
    for (let row = 0; row < 3; row++) {
      const y1 = 160 + row * 168, tall = row === 0;
      for (let x = 10; x < 1004;) {
        const w = tall ? 46 + r() * 34 : 22 + r() * 26, h = tall ? 96 + r() * 44 : 44 + r() * 50, c = PAL[(r() * PAL.length) | 0];
        if (x + w > 1014) break;
        g.fillStyle = c; g.fillRect(x, y1 - h, w, h);
        g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(x, y1 - h, 3, h); g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x + w - 3, y1 - h, 3, h);
        g.fillStyle = r() < 0.5 ? '#efe6cc' : '#1c1a17'; g.fillRect(x + w * 0.16, y1 - h * (0.55 + r() * 0.25), w * 0.68, h * (0.14 + r() * 0.12));
        if (tall) { g.fillStyle = PAL[(r() * PAL.length) | 0]; g.fillRect(x + w * 0.16, y1 - h * 0.34, w * 0.68, h * 0.2); }
        x += w + 3 + r() * 5;
      }
      g.fillStyle = '#5a4630'; g.fillRect(0, y1, 1024, 12); g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, y1 + 12, 1024, 14);
    }
    const sh = g.createLinearGradient(0, 0, 0, 512); sh.addColorStop(0, 'rgba(0,0,0,0.55)'); sh.addColorStop(0.3, 'rgba(0,0,0,0.12)'); sh.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sh; g.fillRect(0, 0, 1024, 512);
  });
  const sign = mk(1024, 168, (g) => {
    g.fillStyle = '#6f1a15'; g.fillRect(0, 0, 1024, 168); g.strokeStyle = '#e2c98a'; g.lineWidth = 6; g.strokeRect(12, 12, 1000, 144);
    g.fillStyle = '#efe2bd'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '700 92px "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", "NSimSun", "Microsoft YaHei", serif';
    ['香烟', '报纸', '糖果'].forEach((s, i) => g.fillText(s, 512 + (i - 1) * 310, 88));
    g.fillStyle = '#e2c98a'; for (const x of [357, 667]) { g.beginPath(); g.arc(x, 84, 9, 0, 6.283); g.fill(); }
  });
  return { goods, sign };
}

// ------------------------------------------------------------------------------------------------ into the scene
/**
 * The Bund's benches, kiosks, bollards and tram poles. `inst` is city.js's instancing helper, P = world.props,
 * M = the world materials (for the painted iron). Small fittings throw no shadow.
 */
export function hdFurniture({ inst, P, M, aniso = 8 }) {
  const s = (o) => new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...o });
  // painted boards (the scan is brown: the tint takes the red out, which leaves bottle green) and painted joinery
  const boards = (tint, size, set = 'planks_floor') => { const m = s({ color: tint }); applySet(m, 1, [set, size, tint, { ns: 0.9 }], aniso); return m; };
  const painted = (tint) => { const m = s({ color: tint }); applySet(m, 1, ['paint', 1.4, tint, { ns: 0.6, rough: 2.4 }], aniso); return m; };
  const linen = (tint) => { const m = s({ color: tint, side: THREE.DoubleSide, roughness: 0.95 }); applySet(m, 1, ['linen', 0.5, tint, { ns: 0.8 }], aniso); return m; };
  const iron = M.metalDark, draw = (parts, mats, list, cast) => { for (const k in parts) if (mats[k]) { const im = inst(parts[k], mats[k], list, null, cast.includes(k)); if (im && mats[k].transparent) im.renderOrder = 3; } };
  draw(benchParts(), { iron, wood: boards(0x5fae94, 1.7) }, P.bench, ['iron', 'wood']);
  draw(bollardParts(), { iron }, P.bollard, ['iron']);
  draw(tramPoleParts(), { iron, porcelain: s({ color: 0x5b2f20, roughness: 0.25 }) }, P.pole.filter((p) => p.kind === 'wire'), ['iron']);
  if (P.kiosk.length) {
    const t = kioskTextures(), zinc = s({ color: 0x8a9298, side: THREE.DoubleSide }); applySet(zinc, 1, ['patina', 1.9, 0xaab4ba, { ns: 0.6, rough: 0.8, metal: 0.4 }], aniso);
    draw(kioskParts(), {
      frame: painted(0x3f5e4a), panel: boards(0x8ae8c6, 1.7), counter: boards(0xd9cdbc, 1.2, 'planks'), inside: s({ color: 0x241d17, roughness: 1 }), roof: zinc, iron, brass: s({ color: 0xb08a3a, roughness: 0.3, metalness: 1 }),
      glass: s({ color: 0x1b2a2e, roughness: 0.05, transparent: true, opacity: 0.3, envMapIntensity: 2, depthWrite: false }), goods: s({ map: t.goods, roughness: 0.7 }), sign: s({ map: t.sign, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 }),
      blindA: linen(0xb24a38), blindB: linen(0xe6dcc0),
    }, P.kiosk, ['frame', 'panel', 'roof', 'counter', 'blindA', 'blindB']);
  }
}

/** lamp-post materials: painted iron from the world's set, white enamel inside the reflector, the globe that glows after dark */
export const lampPostMaterials = (M) => ({ iron: M.metalDark, enamel: new THREE.MeshStandardMaterial({ color: 0xe8e4d6, roughness: 0.35, side: THREE.DoubleSide }), globe: M.lampN });
