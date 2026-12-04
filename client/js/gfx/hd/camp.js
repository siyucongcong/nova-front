// The base camps' stores and guns, modelled (the simple ones stay for the low setting): the field howitzer on its split
// trail, oil drums with rolling hoops, truck tyres with a bar tread, ammunition boxes with rope handles, complete rounds,
// and the ridge tents with sagging canvas, laced doors, guys and pegs. All the same sizes as what they replace.
import * as THREE from 'three';
import { Kit, wheel, sstep } from './build.js';
import { boxUV } from './facades.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const lathe = (prof, seg) => { const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg).toNonIndexed(); g.deleteAttribute('uv'); return g; };

// ------------------------------------------------------------------------------------------------ howitzer
function gunWheel(kit, r, w, side) {
  wheel(kit, r, w, { rim: r * 0.56, tyre: 'dark', disc: 'paint', capKey: 'paint', capR: 0.42, grooves: [], side, seg: 24 });
  for (let k = 0; k < 22; k++) { const a = (k / 22) * Math.PI * 2, odd = k % 2 ? 1 : -1; kit.at(Math.cos(a) * r, Math.sin(a) * r, odd * w * 0.2, () => kit.box('dark', 0.05, 0.085, w * 0.56, 0, 0, 0), 0, 0, a); }
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; kit.add('steel', new THREE.CylinderGeometry(0.018, 0.018, 0.03, 6).rotateX(Math.PI / 2).translate(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2, side * w * 0.36)); }
}

/** same frame and part names as howitzerParts(): muzzle towards -Z, standing on y = 0; parts paint / dark (rubber) / steel */
export function howitzerPartsHD() {
  const kit = new Kit();
  kit.with(new THREE.Matrix4().makeRotationY(Math.PI / 2), () => {      // modelled with +x forward
    for (const s of [-1, 1]) { kit.at(0, 0.6, s * 1.0, () => gunWheel(kit, 0.6, 0.24, s)); kit.rod('steel', [0, 0.6, s * 0.8], [0, 0.6, s * 0.9], 0.13, 0.13, 14); }
    kit.rod('paint', [0, 0.6, -0.9], [0, 0.6, 0.9], 0.06, 0.06, 10);
    // bottom carriage, traversing ring, saddle with its trunnion cheeks, equilibrators
    kit.box('paint', 0.56, 0.2, 0.84, -0.02, 0.74, 0, 0.03);
    kit.add('paint', new THREE.CylinderGeometry(0.2, 0.24, 0.12, 14).translate(0, 0.89, 0));
    kit.box('paint', 0.72, 0.05, 0.52, -0.06, 0.95, 0);
    for (const s of [-1, 1]) {
      const sh = new THREE.Shape(); [[-0.42, 0.95], [0.3, 0.95], [0.26, 1.2], [0.1, 1.42], [-0.1, 1.42], [-0.34, 1.22]].forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
      kit.add('paint', new THREE.ExtrudeGeometry(sh, { depth: 0.035, bevelEnabled: false }).translate(0, 0, s * 0.245 - 0.0175));
      kit.rod('paint', [0, 1.32, s * 0.2], [0, 1.32, s * 0.3], 0.075, 0.075, 12);
      kit.rod('paint', [-0.12, 0.99, s * 0.2], [0.5, 1.3, s * 0.2], 0.045, 0.045, 8); kit.rod('steel', [0.5, 1.3, s * 0.2], [0.86, 1.48, s * 0.2], 0.022, 0.022, 6);
    }
    // the tipping parts at 17 degrees: tube with a breech ring, cradle, recoil cylinder below and recuperator above, sight
    kit.at(0, 1.32, 0, () => {
      kit.latheX('paint', [[0.001, -0.66], [0.15, -0.66], [0.17, -0.62], [0.17, -0.14], [0.15, -0.1], [0.128, -0.08], [0.125, 0.55], [0.11, 0.7], [0.092, 2.3], [0.082, 3.3], [0.095, 3.32], [0.095, 3.46], [0.082, 3.47], [0.058, 3.47], [0.058, 3.25]], 18);
      kit.add('dark', new THREE.CircleGeometry(0.058, 12).rotateY(Math.PI / 2).translate(3.25, 0, 0));
      kit.box('paint', 0.3, 0.4, 0.38, -0.46, 0, 0, 0.04);
      kit.rod('steel', [-0.5, 0.2, 0.19], [-0.74, 0.1, 0.25], 0.014, 0.014, 6); kit.add('steel', new THREE.SphereGeometry(0.03, 8, 6).translate(-0.74, 0.1, 0.25));
      kit.box('paint', 2.1, 0.2, 0.32, 0.55, -0.25, 0, 0.04);
      kit.rod('paint', [1.55, -0.25, 0], [1.9, -0.25, 0], 0.07, 0.07, 12); kit.rod('steel', [1.9, -0.25, 0], [1.96, -0.25, 0], 0.04, 0.04, 8);
      kit.rod('paint', [-0.3, 0.2, 0], [1.25, 0.2, 0], 0.062, 0.062, 12); kit.box('paint', 0.07, 0.42, 0.2, 1.25, 0.04, 0, 0.02);
      for (const x of [0.1, 0.9]) kit.box('paint', 0.06, 0.34, 0.3, x, -0.06, 0, 0.02);                                  // bands holding the tube to the cradle
      kit.box('paint', 0.12, 0.1, 0.08, -0.12, 0.16, 0.24); kit.rod('steel', [-0.12, 0.2, 0.26], [-0.12, 0.42, 0.26], 0.022, 0.022, 8); kit.box('steel', 0.09, 0.05, 0.05, -0.1, 0.445, 0.26);
    }, 0, 0, 0.3);
    // shield: two halves either side of the tube, the upper edge folded back, an apron below; angle irons, rivets, a sight port
    kit.mirror(() => {
      kit.box('paint', 0.03, 0.24, 0.64, 0.34, 1.04, 0.52); kit.box('paint', 0.03, 0.88, 0.86, 0.34, 1.6, 0.63);
      kit.at(0.34, 2.04, 0.63, () => kit.box('paint', 0.03, 0.34, 0.86, 0, 0.17, 0), 0, 0, 0.6);
      kit.box('paint', 0.025, 0.34, 0.62, 0.345, 0.75, 0.52);
      kit.box('paint', 0.04, 1.06, 0.03, 0.31, 1.5, 0.3); kit.box('paint', 0.04, 0.84, 0.03, 0.31, 1.6, 0.98);
      kit.rod('steel', [0.32, 1.7, 0.5], [-0.3, 1.0, 0.3], 0.014, 0.014, 5, false);
      const rivet = (y, z) => kit.add('paint', new THREE.CylinderGeometry(0.012, 0.012, 0.012, 6).rotateZ(Math.PI / 2).translate(0.358, y, z));
      for (let k = 0; k < 6; k++) { rivet(1.99, 0.26 + k * 0.15); rivet(1.21, 0.26 + k * 0.15); } for (let k = 0; k < 4; k++) rivet(1.36 + k * 0.16, 1.02);
      kit.box('paint', 0.012, 0.13, 0.18, 0.36, 1.74, 0.48); for (const z of [0.42, 0.54]) kit.rod('steel', [0.366, 1.81, z - 0.02], [0.366, 1.81, z + 0.02], 0.01, 0.01, 5);
    });
    // split trail: box beams hinged under the saddle, spades, handles, a lunette on one
    for (const s of [-1, 1]) kit.at(-0.15, 0.62, s * 0.34, () => {
      kit.box('paint', 3.3, 0.2, 0.15, -1.65, 0, 0, 0.02);
      kit.add('paint', new THREE.CylinderGeometry(0.075, 0.075, 0.26, 10));
      kit.box('paint', 0.05, 0.44, 0.5, -3.3, -0.14, 0); kit.box('paint', 0.34, 0.03, 0.4, -3.15, 0.115, 0);
      for (const z of [-0.2, 0.2]) kit.at(-3.28, 0.1, z, () => kit.box('paint', 0.3, 0.025, 0.025, 0.15, 0, 0), 0, 0, -0.9);
      kit.tube('steel', [[-2.3, 0.1, s * 0.03], [-2.32, 0.2, s * 0.03], [-2.58, 0.2, s * 0.03], [-2.6, 0.1, s * 0.03]], 0.012, 5);
      kit.box('paint', 0.5, 0.12, 0.13, -1.2, 0.16, 0, 0.015); kit.box('steel', 0.04, 0.05, 0.14, -1.2, 0.16, 0);
      if (s > 0) kit.add('steel', new THREE.TorusGeometry(0.07, 0.022, 6, 14).rotateX(Math.PI / 2).translate(-3.42, 0.06, 0));
    }, s * 0.27, 0, 0.145);
    // elevating and traversing handwheels on the left
    const hand = (x, y, z, ry) => kit.at(x, y, z, () => { kit.add('steel', new THREE.TorusGeometry(0.12, 0.012, 5, 16)); for (let k = 0; k < 3; k++) kit.rod('steel', [0, 0, 0], [Math.cos(k * 2.094) * 0.12, Math.sin(k * 2.094) * 0.12, 0], 0.008, 0.008, 4, false); kit.rod('steel', [0.12, 0, 0], [0.12, 0, 0.07], 0.012, 0.012, 6); kit.rod('steel', [0, 0, -0.14], [0, 0, 0], 0.015, 0.015, 6); }, ry);
    hand(-0.18, 1.12, 0.42, 0); hand(-0.4, 1.06, 0.3, -Math.PI / 2);
  });
  const out = kit.build();
  boxUV(out.paint, 2);
  return out;
}

// ------------------------------------------------------------------------------------------------ stores
/** a 200-litre drum, 0.6 m across and 0.9 m high: chimes, two rolling hoops, a sunk head with its bungs */
export function drumGeo() {
  const kit = new Kit();
  kit.latheY('p', [[0.001, 0.012], [0.26, 0.012], [0.275, 0], [0.296, 0], [0.3, 0.012], [0.3, 0.03], [0.292, 0.036], [0.292, 0.28], [0.304, 0.295], [0.304, 0.305], [0.292, 0.32], [0.292, 0.58], [0.304, 0.595], [0.304, 0.605], [0.292, 0.62],
    [0.292, 0.864], [0.3, 0.87], [0.3, 0.888], [0.296, 0.9], [0.275, 0.9], [0.272, 0.876], [0.001, 0.876]], 22);
  kit.add('p', new THREE.CylinderGeometry(0.036, 0.04, 0.018, 10).translate(0.17, 0.885, 0)); kit.add('p', new THREE.CylinderGeometry(0.016, 0.018, 0.014, 8).translate(-0.15, 0.883, 0.09));
  return boxUV(kit.build().p, 2);
}

/** a truck tyre lying flat, 1.1 m across and 0.3 m thick, centred on the origin */
export function tyreGeo() {
  const kit = new Kit(), r = 0.55, rim = 0.28, hw = 0.15, rb = rim + (r - rim) * 0.35;
  kit.latheY('p', [[rim, -hw * 0.82], [rb, -hw * 1.04], [r * 0.93, -hw], [r * 0.985, -hw * 0.8], [r, -hw * 0.5], [r, hw * 0.5], [r * 0.985, hw * 0.8], [r * 0.93, hw], [rb, hw * 1.04], [rim, hw * 0.82]], 26);
  kit.latheY('p', [[rim, hw * 0.82], [rim + 0.03, hw * 0.62], [r * 0.84, hw * 0.6], [r * 0.9, 0], [r * 0.84, -hw * 0.6], [rim + 0.03, -hw * 0.62], [rim, -hw * 0.82]], 26);      // the inside, seen through the hole
  for (let k = 0; k < 22; k++) { const a = (k / 22) * Math.PI * 2, odd = k % 2 ? 1 : -1; kit.at(Math.cos(a) * r, odd * 2 * hw * 0.2, Math.sin(a) * r, () => kit.box('p', 0.05, 2 * hw * 0.56, 0.085), -a); }
  return kit.build().p;
}

/** a complete round standing on its base: { brass, shell } */
export function roundParts() {
  return {
    brass: lathe([[0.001, 0], [0.06, 0], [0.06, 0.012], [0.054, 0.016], [0.056, 0.03], [0.056, 0.3], [0.051, 0.34], [0.051, 0.362]], 14),
    shell: lathe([[0.051, 0.362], [0.0535, 0.366], [0.0535, 0.378], [0.051, 0.382], [0.051, 0.47], [0.045, 0.53], [0.032, 0.59], [0.018, 0.622], [0.013, 0.64], [0.001, 0.646]], 14),
  };
}

/** an ammunition box 0.82 x 0.3 x 0.42 centred on the origin: { paint, steel, rope } */
export function ammoBoxParts() {
  const kit = new Kit();
  kit.box('paint', 0.82, 0.25, 0.42, 0, -0.025, 0); kit.box('paint', 0.84, 0.05, 0.44, 0, 0.125, 0);
  for (const x of [-0.26, 0.26]) kit.box('paint', 0.07, 0.014, 0.44, x, 0.157, 0);                                    // battens on the lid
  for (const s of [-1, 1]) {
    for (const z of [-0.14, 0.14]) kit.box('paint', 0.022, 0.25, 0.05, s * 0.421, -0.025, z);                          // cleats on the ends
    kit.add('rope', new THREE.TorusGeometry(0.07, 0.011, 5, 10, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(s * 0.445, 0.02, 0));
    kit.box('steel', 0.05, 0.085, 0.012, s * 0.24, 0.085, 0.222); kit.box('steel', 0.03, 0.03, 0.02, s * 0.24, 0.07, 0.228);     // hasps at the front
    kit.box('steel', 0.08, 0.05, 0.01, s * 0.24, 0.1, -0.222);                                                         // hinges at the back
  }
  const G = kit.build(); boxUV(G.paint, 2);
  return G;
}

// ------------------------------------------------------------------------------------------------ ridge tent
/**
 * A ridge tent w wide, len long (the ridge along z) and h high, inside the plain prism it replaces: canvas that sags
 * between the ridge and the pegs, a laced door in each end, pole spikes, guys and pegs. Returns { canvas, wood }.
 */
export function tentPartsHD(w, len, h) {
  const hw = w / 2, hl = len / 2, NP = 4, P = [], I = [], nl = Math.hypot(h, hw), nx = h / nl, ny = hw / nl;
  const peg = (t) => Math.abs(Math.sin(Math.PI * t * NP)), fade = (t) => sstep(0, 0.1, t) * sstep(1, 0.9, t);
  const grid = (nu, nv, f) => { const o = P.length / 3; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(...f(i / nu, j / nv)); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = o + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; I.push(a, b, d, a, d, c); } };
  for (const sx of [-1, 1]) grid(NP * 6, 7, (t, s) => {      // the two slopes: t along the ridge, s from the ridge down to the hem
    const d = (0.085 * Math.pow(Math.sin(Math.PI * s), 0.8) * (0.5 + 0.5 * peg(t)) + 0.014 * Math.cos(2 * Math.PI * t * NP) * s * s) * fade(t);
    return [sx * (hw * s - nx * d), h * (1 - s) - ny * d - 0.035 * Math.sin(Math.PI * t) * (1 - s) + 0.05 * peg(t) * Math.pow(s, 5), -hl + len * t];
  });
  for (const sz of [-1, 1]) grid(8, 6, (u, v) => { const x = (u * 2 - 1) * hw * (1 - v); return [x, h * v, sz * (hl - 0.04 * Math.sin(Math.PI * v) * Math.cos((Math.PI * (u - 0.5))))]; });      // the ends, drawn in a little
  let cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); cg.setIndex(I); cg.computeVertexNormals(); cg = cg.toNonIndexed();
  cg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((cg.attributes.position.count) * 2), 2));
  const kit = new Kit(); kit.add('canvas', cg);
  for (const sz of [-1, 1]) {
    // the door: one flap lapped over the other, toggles down the lap; a spike and a ball on the pole; two guys to pegs
    const lap = new THREE.BufferGeometry(), z = sz * (hl + 0.012), top = h * 0.84;
    lap.setAttribute('position', new THREE.Float32BufferAttribute([-0.02, 0.02, z, 0.16, 0.02, z, 0.03, top, z, -0.02, 0.02, z, 0.03, top, z, -0.02, top, z], 3)); lap.computeVertexNormals(); kit.add('canvas', lap);
    for (let k = 0; k < 5; k++) kit.rod('wood', [0.04, 0.3 + k * 0.36, z + sz * 0.012], [0.11 - k * 0.012, 0.3 + k * 0.36, z + sz * 0.012], 0.011, 0.011, 5);
    kit.rod('wood', [0, h - 0.06, sz * (hl - 0.05)], [0, h + 0.13, sz * (hl - 0.05)], 0.02, 0.012, 6); kit.add('wood', new THREE.SphereGeometry(0.03, 8, 6).translate(0, h + 0.14, sz * (hl - 0.05)));
    for (const sx of [-1, 1]) { const pz = sz * (hl + 1.5), px = sx * 0.95; kit.rod('rope', [0, h + 0.05, sz * (hl - 0.05)], [px, 0.12, pz], 0.008, 0.008, 4, false); kit.at(px, 0, pz, () => kit.box('wood', 0.035, 0.34, 0.035, 0, 0.1, 0), 0, -sz * 0.35, sx * 0.2); }
  }
  // pegs along both hems with a loop of line to each
  for (const sx of [-1, 1]) for (let k = 0; k <= NP; k++) { const z = -hl + (len * k) / NP + (k === 0 ? 0.05 : k === NP ? -0.05 : 0); kit.at(sx * (hw + 0.14), 0, z, () => kit.box('wood', 0.035, 0.3, 0.035, 0, 0.08, 0), 0, 0, sx * 0.4); kit.rod('rope', [sx * (hw - 0.02), 0.03, z], [sx * (hw + 0.17), 0.16, z], 0.007, 0.007, 4, false); }
  const G = kit.build(); boxUV(G.canvas, 1.5);
  return { canvas: G.canvas, wood: G.wood, rope: G.rope };
}
