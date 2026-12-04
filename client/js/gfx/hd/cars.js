// Motor cars of the late forties for the Bund's kerbs: a four-door saloon with a long crowned bonnet, pontoon wings
// flowing into the doors, a two-piece windscreen, chrome grille, bumpers with over-riders, whitewall tyres on pressed
// wheels, and a trimmed interior behind real (see-through) glass.
// Local frame: +x forward, +y up, wheels on y = 0, about 4.6 m long. Built once, drawn instanced.
import * as THREE from 'three';
import { Kit, ring, wheel, lerp } from './build.js';

// C1 curve through [x, value] knots (x increasing): cubic Hermite with finite-difference tangents
export function spline(knots) {
  const n = knots.length, m = [];
  for (let k = 0; k < n; k++) { const a = knots[Math.max(0, k - 1)], b = knots[Math.min(n - 1, k + 1)]; m.push((b[1] - a[1]) / (b[0] - a[0] || 1)); }
  return (x) => {
    if (x <= knots[0][0]) return knots[0][1]; if (x >= knots[n - 1][0]) return knots[n - 1][1];
    let k = 1; while (knots[k][0] < x) k++;
    const [x0, y0] = knots[k - 1], [x1, y1] = knots[k], h = x1 - x0, t = (x - x0) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[k - 1] + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m[k];
  };
}

const NH = 16, NR = 2 * (NH - 1);                         // points in half a body ring, in a whole one
const hq = (jj) => (jj < NH - 1 ? jj : NR - 1 - jj);     // which quad of the half ring a quad of the whole ring is
const other = (h) => (h === 0 || h === NH - 1 ? h : NR - h);   // the same point on the far side

// half ring of the body at one station, bottom centre → sill → waist → belt → shoulder → corner (roof edge / bonnet shoulder) → top centre
function section({ B, W, ym, Ws, Wc, yc, T }) {
  const p = [[0, B], [W * 0.55, B], [W * 0.92, B + 0.004], [W * 0.988, B + 0.09], [W, lerp(B, ym, 0.55)], [W, ym - 0.09], [W * 0.995, ym], [Ws, ym + 0.03]];
  for (let k = 1; k <= 3; k++) { const t = k / 4; p.push([lerp(Ws, Wc, t), lerp(ym + 0.03, yc, t)]); }
  p.push([Wc, yc]);
  for (let k = 1; k <= 3; k++) { const a = ((k / 4) * Math.PI) / 2; p.push([Wc * Math.pow(Math.cos(a), 0.8), yc + (T - yc) * Math.pow(Math.sin(a), 0.9)]); }
  p.push([0, T]);
  return p;
}

export function sedanParts() {
  const kit = new Kit();
  // ---- the shell: hull lines along the car (x from tail to nose)
  const W = spline([[-2.3, 0.3], [-2.2, 0.5], [-1.9, 0.64], [-1.4, 0.715], [-0.6, 0.775], [0.1, 0.775], [0.62, 0.73], [1.2, 0.56], [1.8, 0.45], [2.1, 0.37], [2.22, 0.24]]);
  const Bt = spline([[-2.3, 0.52], [-2.1, 0.4], [-1.8, 0.34], [1.9, 0.34], [2.1, 0.42], [2.22, 0.5]]);
  const Ym = spline([[-2.3, 0.6], [-2.15, 0.71], [-1.85, 0.89], [-1.5, 1.02], [-0.5, 1.065], [0.62, 1.045], [1.2, 0.975], [1.8, 0.895], [2.1, 0.82], [2.22, 0.74]]);
  const roofY = spline([[-0.95, 1.47], [-0.6, 1.525], [-0.2, 1.54], [0.3, 1.5]]), crown = spline([[-0.95, 0.085], [-0.6, 0.125], [-0.1, 0.13], [0.12, 0.105], [0.3, 0.055]]), roofW = spline([[-0.95, 0.525], [-0.4, 0.565], [0.3, 0.545]]);
  const XS = [-2.3, -2.27, -2.2, -2.1, -1.95, -1.8, -1.65, -1.5, -1.36, -1.22, -1.08, -0.95, -0.86, -0.76, -0.6, -0.4, -0.2, -0.12, -0.06, 0.12, 0.3, 0.62, 0.8, 1.0, 1.2, 1.4, 1.6, 1.8, 1.95, 2.08, 2.16, 2.22];
  const iOf = (x) => XS.findIndex((v) => Math.abs(v - x) < 1e-6);
  const iBase = iOf(-1.5), iRoofR = iOf(-0.95), iC = iOf(-0.76), iB0 = iOf(-0.12), iB1 = iOf(-0.06), iTop = iOf(0.3), iCowl = iOf(0.62), iGrille = iOf(1.95), iDoorR = iOf(-0.86);
  const P = XS.map((x, i) => {
    const w = W(x), ym = Ym(x), b = Bt(x); let Ws = w - 0.03, Wc = w - 0.12, yc = ym + 0.075, T = yc + 0.04;
    if (i >= iRoofR && i <= iTop) { Wc = roofW(x); yc = roofY(x); T = yc + crown(x); Ws = w - 0.035; }
    else if (i > iBase && i < iRoofR) { const t = (x + 1.5) / 0.55, e = t * t * (3 - 2 * t); Wc = lerp(w - 0.12, 0.525, e); yc = lerp(ym + 0.075, roofY(-0.95), t); T = yc + lerp(0.04, crown(-0.95), t); Ws = w - 0.035; }      // the back light and its pillars
    if (x > 2.0 || x < -2.15) { const k = x > 0 ? (x - 2.0) / 0.22 : (-2.15 - x) / 0.15; Wc = Math.max(0.02, w - 0.12 - k * 0.04); }
    return ring(x, section({ B: b, W: w, ym, Ws, Wc: Math.max(0.02, Math.min(Wc, w - 0.02)), yc, T }));
  });
  const mat = (i, jj) => {
    const q = hq(jj);
    if (q >= 7 && q <= 10) { if (i >= iCowl - 1 && i < iCowl) return 'glass'; if (i >= iB1 && i < iTop) return 'glass'; if (i >= iC && i < iB0) return 'glass'; return 'paint'; }      // quarter light, front and rear door glass
    if (q >= 11) { if (i === iTop) return 'glass'; if (i >= iBase && i < iRoofR && q >= 12) return 'glass'; return 'paint'; }                                                       // windscreen, back light
    if (i >= iGrille && q >= 2 && q <= 5) return 'dark';                                                                                                                              // behind the grille bars
    return 'paint';
  };
  const body = kit.skin(P, { closed: true, mat, capA: 'paint', capB: 'dark', crease: 36, inner: { key: 'trimIn', d: 0.022 } });
  // ---- mouldings and rubbers laid on the shell
  const both = (fn) => { fn((h) => h); fn(other); };
  const line = (h, i0, i1) => (s) => { const out = []; for (let i = i0; i <= i1; i++) out.push([i, s(h)]); return out; };
  const hoop = (i, h0, h1) => (s) => { const out = []; for (let h = h0; h <= h1; h++) out.push([i, s(h)]); return out; };
  both((s) => {
    kit.trim('chrome', body, line(6, iOf(-1.95), iOf(1.8))(s), 0.026, 0.008);                 // belt moulding, tail to nose
    kit.trim('rubber', body, line(7, iC, iB0)(s), 0.02, 0.006); kit.trim('rubber', body, line(7, iB1, iTop)(s), 0.02, 0.006);
    kit.trim('chrome', body, line(11, iRoofR, iTop)(s), 0.022, 0.012);                         // drip rail along the roof edge
    kit.trim('paint', body, line(11, iTop, iCowl)(s), 0.075, 0.014);                           // screen pillar
    kit.trim('paint', body, hoop(iB0, 7, 11)(s), 0.02, 0.008); kit.trim('paint', body, hoop(iB1, 7, 11)(s), 0.02, 0.008);
    kit.trim('rubber', body, hoop(iC, 7, 11)(s), 0.022, 0.007);
    kit.trim('rubber', body, line(12, iBase, iRoofR)(s), 0.024, 0.008);                        // sides of the back light
    for (const x of [0.55, -0.09, -0.86]) kit.trim('dark', body, hoop(iOf(x) >= 0 ? iOf(x) : iB1, 2, 7)(s), 0.016, 0.002);      // door shut lines
    kit.trim('dark', body, line(9, iCowl, iOf(1.95))(s), 0.014, 0.002);                        // bonnet side shut line
  });
  const across = (i, h0) => { const out = []; for (let h = h0; h <= NH - 1; h++) out.push([i, h]); for (let h = NH - 2; h >= h0; h--) out.push([i, other(h)]); return out; };
  kit.trim('rubber', body, across(iTop, 11), 0.028, 0.009); kit.trim('chrome', body, across(iCowl, 11), 0.03, 0.01);          // screen header and sill
  kit.trim('rubber', body, across(iRoofR, 12), 0.026, 0.008); kit.trim('rubber', body, across(iBase, 12), 0.026, 0.008);
  kit.trim('chrome', body, [[iCowl, NH - 1], [iTop, NH - 1]], 0.035, 0.012);                                                  // centre bar of the two-piece screen
  kit.trim('chrome', body, line(NH - 1, iCowl, iOf(2.16))((h) => h), 0.03, 0.01);                                              // bonnet centre strip
  kit.trim('dark', body, across(iOf(-1.65), 9), 0.016, 0.002);                                                               // boot lid

  // ---- wings (open shells over the wheels, the lower edge follows the wheel arch)
  const wing = (x0, x1, xc, o) => {
    const n = 24, R = 0.46, rows = [];
    for (let k = 0; k <= n; k++) {
      const x = lerp(x0, x1, k / n), w = W(x), fade = o.fade(x), out = lerp(w + 0.012, o.out, fade) * (o.taper ? o.taper(x) : 1), crest = o.crest(x), drop = 0.02 + 0.09 * fade;
      const dx = x - xc, arch = (Math.abs(dx) < R ? 0.36 + Math.sqrt(R * R - dx * dx) : 0.32) + (o.lift ? o.lift(x) : 0), low = lerp(Math.min(Bt(x) + 0.03, crest - drop - 0.04), Math.min(arch, crest - drop - 0.04), Math.min(1, fade * 1.6));
      const zi = w - 0.03, row = [];
      for (let a = 0; a <= 5; a++) { const th = (a / 5) * Math.PI * 0.5; row.push(new THREE.Vector3(x, crest - drop * (1 - Math.cos(th)), lerp(zi, out, Math.pow(Math.sin(th), 0.8)))); }
      row.push(new THREE.Vector3(x, lerp(crest - drop, low, 0.5), out + 0.004), new THREE.Vector3(x, low + 0.02, out), new THREE.Vector3(x, low, out - 0.012), new THREE.Vector3(x, low, out - 0.05));
      rows.push(row);
    }
    return rows;
  };
  kit.mirror(() => {
    const front = wing(0.2, 2.2, 1.38, { out: 0.845, taper: (x) => lerp(0.9, 1, Math.min(1, (2.2 - x) / 0.25)), crest: spline([[0.2, 0.62], [0.7, 0.8], [1.2, 0.9], [1.6, 0.925], [2.0, 0.86], [2.2, 0.74]]), fade: (x) => Math.min(1, Math.max(0, (x - 0.2) / 0.75)), lift: (x) => (x > 1.86 ? (x - 1.86) * 0.5 : 0) });
    kit.skin(front, { key: 'paint', crease: 40, capB: 'paint', flip: true });
    const rear = wing(-2.26, -0.7, -1.4, { out: 0.855, crest: spline([[-2.26, 0.66], [-2.0, 0.8], [-1.6, 0.875], [-1.2, 0.86], [-0.7, 0.66]]), fade: (x) => Math.min(1, Math.max(0, (-0.7 - x) / 0.6)) * Math.min(1, Math.max(0.55, (x + 2.3) / 0.25)) });
    kit.skin(rear, { key: 'paint', crease: 40, capA: 'paint', flip: true });
    // head lamp faired into the wing, side lamp under it; tail lamp on the rear wing
    kit.latheX('paint', [[0.001, -0.3], [0.07, -0.26], [0.105, -0.1], [0.112, 0.0]], 20, 2.12, 0.79, 0.6);
    kit.latheX('chrome', [[0.112, 0.0], [0.118, 0.012], [0.112, 0.03], [0.098, 0.034]], 20, 2.12, 0.79, 0.6);
    kit.latheX('lens', [[0.098, 0.03], [0.07, 0.046], [0.035, 0.054], [0.001, 0.056]], 20, 2.12, 0.79, 0.6);
    kit.latheX('chrome', [[0.001, -0.05], [0.034, -0.03], [0.038, 0.0]], 12, 2.16, 0.62, 0.62); kit.latheX('lens', [[0.034, 0.0], [0.02, 0.012], [0.001, 0.015]], 12, 2.16, 0.62, 0.62);
    kit.at(-2.245, 0.7, 0.67, () => { kit.latheX('chrome', [[0.04, 0.0], [0.043, 0.03], [0.03, 0.05]], 12); kit.latheX('tail', [[0.03, 0.048], [0.018, 0.066], [0.001, 0.07]], 12); }, Math.PI);
    // door handles, wiper, bumper irons
    for (const x of [-0.02, -0.8]) { kit.box('chrome', 0.13, 0.018, 0.02, x, 0.97, W(x) + 0.02, 0.008); kit.box('chrome', 0.03, 0.03, 0.03, x + 0.04, 0.97, W(x) + 0.005, 0.01); }
    kit.rod('dark', [0.6, 1.13, 0.3], [0.47, 1.28, 0.12], 0.006, 0.006, 5); kit.box('dark', 0.02, 0.012, 0.24, 0.465, 1.285, 0.12);
    kit.box('steel', 0.3, 0.035, 0.03, 2.2, 0.45, 0.38); kit.box('steel', 0.3, 0.035, 0.03, -2.28, 0.45, 0.4);
  });
  // ---- grille: chrome bars wrapped round the nose, a centre spine, a mascot
  for (let k = 0; k < 6; k++) { const y = 0.47 + k * 0.058, pts = []; for (const z of [-0.39, -0.33, -0.22, -0.1, 0, 0.1, 0.22, 0.33, 0.39]) { const a = Math.abs(z); let x = 2.25; for (let xx = 2.25; xx > 1.7; xx -= 0.01) if (W(xx) >= a) { x = xx; break; } pts.push([x + 0.03, y, z * 1.02]); } kit.tube('chrome', pts, 0.013, 6); }
  kit.box('chrome', 0.03, 0.42, 0.035, 2.262, 0.62, 0, 0.012); kit.box('chrome', 0.2, 0.035, 0.02, 2.14, 0.9, 0, 0.008); kit.box('chrome', 0.1, 0.05, 0.012, 2.2, 0.915, 0, 0.005);
  // ---- bumpers: a curved blade with two over-riders, number plates
  const blade = (x0, sgn, y) => { const rows = []; for (let k = 0; k <= 16; k++) { const z = lerp(-0.92, 0.92, k / 16), x = x0 - sgn * 0.16 * Math.pow(Math.abs(z) / 0.92, 2.4), row = []; for (let a = 0; a < 10; a++) { const th = (a / 10) * Math.PI * 2; row.push(new THREE.Vector3(x + sgn * Math.cos(th) * 0.028, y + Math.sin(th) * 0.058 * (1 - 0.25 * Math.pow(Math.abs(z) / 0.92, 3)), z)); } rows.push(row); } kit.skin(rows, { key: 'chrome', closed: true, capA: 'chrome', capB: 'chrome', flip: sgn > 0 }); };
  blade(2.34, 1, 0.45); blade(-2.42, -1, 0.45);
  for (const z of [-0.3, 0.3]) { kit.box('chrome', 0.06, 0.2, 0.06, 2.37, 0.47, z, 0.025); kit.box('chrome', 0.06, 0.2, 0.06, -2.45, 0.47, z, 0.025); }
  kit.box('plate', 0.012, 0.11, 0.3, 2.385, 0.36, 0); kit.box('plate', 0.012, 0.11, 0.3, -2.405, 0.62, 0); kit.box('chrome', 0.02, 0.03, 0.34, -2.4, 0.69, 0, 0.008);
  // ---- running gear: wheels, axles, the underside
  for (const [x, z] of [[1.38, 0.725], [1.38, -0.725], [-1.4, 0.735], [-1.4, -0.735]]) kit.at(x, 0.36, z, () => wheel(kit, 0.36, 0.175, { white: true, rim: 0.215, capR: 0.62, side: Math.sign(z) }));
  kit.rod('dark', [1.38, 0.36, -0.7], [1.38, 0.36, 0.7], 0.035, 0.035, 8); kit.rod('dark', [-1.4, 0.36, -0.7], [-1.4, 0.36, 0.7], 0.04, 0.04, 8);
  kit.add('dark', new THREE.SphereGeometry(0.13, 10, 8).translate(-1.4, 0.36, 0)); kit.box('dark', 3.3, 0.1, 1.0, 0, 0.3, 0); kit.rod('steel', [-2.38, 0.3, 0.42], [-1.7, 0.3, 0.42], 0.022, 0.022, 8);
  // ---- inside: bench seats, dashboard, wheel, parcel shelf
  for (const [x, w, hb] of [[-0.02, 1.3, 0.54], [-1.0, 1.12, 0.46]]) { kit.box('seat', 0.5, 0.2, w, x, 0.62, 0, 0.07); kit.at(x - 0.3, 0.68 + hb / 2, 0, () => kit.box('seat', 0.16, hb, w, 0, 0, 0, 0.07), 0, 0, 0.16); }
  kit.box('dash', 0.2, 0.2, 1.3, 0.6, 0.96, 0, 0.05); kit.box('trimIn', 0.4, 0.04, 1.08, -1.36, 1.04, 0);
  kit.at(0.36, 1.08, -0.36, () => { kit.add('dark', new THREE.TorusGeometry(0.19, 0.014, 6, 22).rotateY(Math.PI / 2)); kit.rod('dark', [0, 0, 0], [0.3, -0.16, 0], 0.016, 0.016, 6); for (let a = 0; a < 3; a++) kit.rod('dark', [0, 0, 0], [0, Math.cos(a * 2.094) * 0.19, Math.sin(a * 2.094) * 0.19], 0.008, 0.008, 4); }, 0, 0, -0.42);
  return kit.build();
}

/** car materials shared by all the saloons; `paint` is white so that each car's own colour comes from its instance colour */
export function carMaterials() {
  const s = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, ...o });
  return {
    paint: s({ color: 0xffffff, roughness: 0.28, metalness: 0.55, envMapIntensity: 1.3 }),
    glass: s({ color: 0x1b2a2e, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.42, envMapIntensity: 2.4, depthWrite: false }),
    chrome: s({ color: 0xb4b9bf, roughness: 0.2, metalness: 1, envMapIntensity: 1.0 }), steel: s({ color: 0x2b2d30, roughness: 0.5, metalness: 0.6 }),
    rubber: s({ color: 0x141516, roughness: 0.92 }), dark: s({ color: 0x0c0d0e, roughness: 0.8 }), white: s({ color: 0xd9d6cb, roughness: 0.8 }),
    lens: s({ color: 0xdcdccf, roughness: 0.12, metalness: 0.2, envMapIntensity: 1.6, emissive: new THREE.Color(1, 0.86, 0.6), emissiveIntensity: 0 }), tail: s({ color: 0x7a0f0c, roughness: 0.25, emissive: new THREE.Color(1, 0.08, 0.04), emissiveIntensity: 0 }),
    plate: s({ color: 0x15161a, roughness: 0.6 }), seat: s({ color: 0x5a3a2a, roughness: 0.85 }), dash: s({ color: 0x3a2a20, roughness: 0.5 }), trimIn: s({ color: 0x4a4038, roughness: 0.95 }),
  };
}
export const CAR_COLOURS = [[0.035, 0.035, 0.04], [0.26, 0.05, 0.05], [0.07, 0.11, 0.2], [0.09, 0.16, 0.12], [0.33, 0.3, 0.24], [0.2, 0.21, 0.22]];
