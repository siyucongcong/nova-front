// The Bund, Shanghai, about 1950 — the second battlefield.
//
// Axes: +x runs north along Zhongshan East 1st Road (toward Suzhou Creek and the Garden Bridge), +z is east, out over the
// Huangpu. From west to east the map is: lilong shophouses | a cobbled back street | the row of banks and hotels | the
// Bund roadway with its tram tracks | the promenade lawns | the quay, three pontoon jetties, the river.
// Everything here is collision + a description of pieces; the client (gfx/scenery.js, gfx/city.js) decides how it looks.
// The buildings are loose, down-scaled impressions of the famous fronts (a domed bank, a customs house with a clock tower,
// a club, a brick hotel, an Art Deco block under a green pyramid), not surveys of them.
import { mulberry32 } from './util.js';
import { lilongBuild, lilongRoute } from './lilong.js';

export const BUND = { QZ: 36, WL: -0.35, BED: -2.2, DECK: 0.3, SHORE: 560, CREEK0: 131, CREEK1: 172, NANJING: [42, 54] };
// ground level everywhere, in and far beyond the playable grid: the city is flat, the river and the creek are cut into it
export const bundHeight = (x, z) => ((z > BUND.QZ + 0.6 && z < BUND.SHORE) || (x > BUND.CREEK0 && x < BUND.CREEK1 && z <= BUND.QZ + 0.6 && z > -900) ? BUND.BED : 1.2);

export function bundSetup(k) {
  const { H, mud, pieces, colliders, props, buildings, lamps, doors, windows, trees, KIND, NC, YV } = k;
  let drawn = 0;                              // how many numbers of this map's own stream have been used (see the lilong)
  const rnd0 = mulberry32(k.seed + 1950), rnd = () => (drawn++, rnd0()), P = YV + 0.03, FL = YV + 0.2, { QZ, WL, BED, DECK } = BUND;
  k.forCells(-999, -999, 999, 999, (x, z, i) => { H[i] = bundHeight(x, z); mud[i] = H[i] < 0 ? 0.9 : 0.72; });

  const signs = [], cases = [], clocks = [], walk = [], lawns = [], bills = [], posts = [], deco = [];
  Object.assign(props, { tram: [], car: [], rickshaw: [], cargo: [], bench: [], kiosk: [], bollard: [], pole: [], vat: [] });

  const F = k.mkFrame(0, 0, 0, 0);          // world coordinates, absolute heights
  const box = (m, x0, x1, y0, y1, z0, z1, o) => k.addBox(F, m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, o);
  const pave = (m, x0, x1, z0, z1) => box(m, x0, x1, P - 0.12, P, z0, z1);
  // something hung on a wall face: ax 'x' = the face runs along x at z = at, 'z' = along z at x = at; out = which way it looks
  const put = (m, ax, at, out, c, y, dn, su, sy, sn) => (ax === 'x' ? k.addBox(F, m, c, y, at + out * dn, su, sy, sn, NC) : k.addBox(F, m, at + out * dn, y, c, sn, sy, su, NC));
  const col = (m, x, z, y0, y1, r, solid = true, r2 = r * 0.88) => { pieces.push({ k: 'cyl', m, x, y: y0, z, r, r2, h: y1 - y0, seg: 14 }); if (solid) colliders.push({ t: 1, x, z, r, y0, y1, k: KIND.STONE }); };
  const dome = (m, x, y, z, r, h = r) => pieces.push({ k: 'dome', m, x, y, z, r, h });
  const sign = (x, y, z, yaw, w, h, text, c = 0, o = {}) => signs.push({ x, y, z, yaw, w, h, text, c, ...o });

  // rows of windows on a face, with sills, optional heads and optional piers between the bays
  const rows = (ax, at, out, a, b, ys, o = {}) => {
    const bay = o.bay || 3.2, w = o.w || 1.25, h = o.h || 1.9, n = Math.max(1, Math.round((b - a) / bay)), st = (b - a) / n;
    for (const y of ys) for (let i = 0; i < n; i++) {
      const c = a + st * (i + 0.5), wm = rnd() < (o.lit ?? 0.28) ? 'winLit' : 'winDark';
      if (o.skip && o.skip(c)) continue;                 // something else stands on the wall here (the draw above keeps the random stream as it was)
      put(wm, ax, at, out, c, y + h / 2, 0.035, w, h, 0.07);
      put(o.trim || 'stoneTrim', ax, at, out, c, y - 0.09, 0.1, w + 0.34, 0.16, 0.2);
      if (o.head) put(o.trim || 'stoneTrim', ax, at, out, c, y + h + 0.11, 0.07, w + 0.3, 0.2, 0.14);
    }
    if (o.piers) { const y0 = ys[0] - 0.7, y1 = ys[ys.length - 1] + h + 0.7; for (let i = 0; i <= n; i++) put(o.piers, ax, at, out, a + st * i, (y0 + y1) / 2, 0.13, o.pw || 0.55, y1 - y0, 0.26); }
  };
  const dress = (x0, x1, z0, z1, ys, o = {}) => {
    rows('x', z1, 1, x0 + 1, x1 - 1, ys, o); rows('x', z0, -1, x0 + 1, x1 - 1, ys, { ...o, piers: null, head: false });
    rows('z', x0, -1, z0 + 1, z1 - 1, ys, { ...o, piers: null }); rows('z', x1, 1, z0 + 1, z1 - 1, ys, { ...o, piers: null });
  };
  const cornice = (m, x0, x1, z0, z1, y, h = 0.5, p = 0.45) => {
    box(m, x0 - p, x1 + p, y, y + h, z1, z1 + p, NC); box(m, x0 - p, x1 + p, y, y + h, z0 - p, z0, NC);
    box(m, x0 - p, x0, y, y + h, z0, z1, NC); box(m, x1, x1 + p, y, y + h, z0, z1, NC);
  };
  const floors = (y0, n, fh) => Array.from({ length: n }, (_, i) => y0 + i * fh);
  // a course of wall material right round a rectangle, t thick: what a floor slab is let into, so that its edge never
  // shows on a facade (and no slit is left between the wall of one storey and the next)
  const ring = (m, x0, x1, z0, z1, y0, y1, t) => {
    box(m, x0, x1, y0, y1, z1 - t, z1); box(m, x0, x1, y0, y1, z0, z0 + t);
    box(m, x0, x0 + t, y0, y1, z0 + t, z1 - t); box(m, x1 - t, x1, y0, y1, z0 + t, z1 - t);
  };

  // A room: four walls with openings (sorted along each wall) and a floor. e = Bund side (+z), w = back (-z), s = -x, n = +x;
  // `false` leaves a side open. Openings marked door: 1 / win: 1 get a breakable plank door / shutter.
  const room = (m, x0, x1, z0, z1, y0, y1, t, ops = {}, floorM = 'woodFloor') => {
    const h = t / 2;
    for (const [key, ax, lo, hi, at, out] of [['e', 'x', x0, x1, z1 - h, 1], ['w', 'x', x0, x1, z0 + h, -1], ['s', 'z', z0, z1, x0 + h, -1], ['n', 'z', z0, z1, x1 - h, 1]]) {
      const list = ops[key];
      if (list === false) continue;
      k.wallMulti(F, m, ax, lo, hi, at, y0, y1, t, list || []);
      for (const o of list || []) {
        if (o.door === 1) { k.trimDoor(F, ax, at, o, out, t); k.fitting(doors, F, ax, at, o, out, KIND.WOOD); }
        else if (o.win === 1) { k.trimWin(F, ax, at, o, out, t, false); k.fitting(windows, F, ax, at, o, out, KIND.WOOD); }
      }
    }
    if (floorM) { box(floorM, x0 + t, x1 - t, y0 - 0.2, y0, z0 + t, z1 - t); ring(m, x0, x1, z0, z1, y0 - 0.2, y0, t); }
  };
  const D = (c, y = FL, w = 1.3, h = 2.2) => ({ a: c - w / 2, b: c + w / 2, y0: y, y1: y + h, door: 1 });
  const O = (c, y = FL, w = 2.2, h = 3.2) => ({ a: c - w / 2, b: c + w / 2, y0: y, y1: y + h });
  const Wn = (c, y = FL, w = 1.4, sill = 1.05, h = 1.25) => ({ a: c - w / 2, b: c + w / 2, y0: y + sill, y1: y + sill + h, win: 1 });
  const Wo = (c, y = FL, w = 1.3, sill = 1.0, h = 1.4) => ({ a: c - w / 2, b: c + w / 2, y0: y + sill, y1: y + sill + h });
  const lamp = (x, y, z, i = 1.3) => k.lampAt(F, x, y, z, i);
  const crate = (x, y, z, s = 1, yaw = rnd() * 3) => { props.crate.push({ x, y, z, yaw, s }); k.pushBoxCollider(x, y + 0.45 * s, z, 0.9 * s, 0.9 * s, 0.9 * s, yaw, KIND.WOOD); };
  // tarpaulined cargo: the Bund was a working wharf, and a stack of bales is the right height to hide behind
  const cargo = (x, z, yaw, w = 3, l = 5, h = 2.3) => { props.cargo.push({ x, y: P, z, yaw, w, l, h }); k.pushBoxCollider(x, P + h / 2, z, w, h, l, yaw, KIND.SAND); };

  function build() {
    // ================================================================ the ground
    pave('asphalt', -127, 127, -6, 2); pave('cobble', -127, 127, 2, 8); pave('asphalt', -127, 127, 8, 16);
    for (const z of [2.9, 4.3, 5.7, 7.1]) box('metalDark', -127, 127, P, P + 0.02, z - 0.035, z + 0.035, NC);      // tram rails
    pave('paving', -127, 127, -10, -6); pave('paving', -127, 127, 16, 19.6); pave('paving', -127, 127, 28.4, 35.9);
    box('stoneTrim', -127, 127, P, P + 0.1, -6.2, -6, NC); box('stoneTrim', -127, 127, P, P + 0.1, 16, 16.2, NC);
    pave('asphalt', 42, 54, -90, -40);       // Nanking Road, on west past the barricade (the lanes pave themselves: shared/lilong.js)
    const STREETS = [[-104, -100], [-78, -73], [-50, -42], [14, 22], [42, 54], [73, 78], [100, 104]];
    for (const [a, b] of STREETS) pave(b - a > 6 ? 'asphalt' : 'cobble', a, b, -40, -10);
    // promenade: lawns between the cross paths that lead to the jetties
    {
      let a = -73;
      for (const p of [-58, -30, 2, 30, 60, 75]) {
        const b = p - 2;
        if (b - a > 3) {
          k.forCells(a + 0.6, 20.3, b - 0.6, 27.7, (x, z, i) => { mud[i] = 0; });
          for (const z of [19.6, 28.15]) box('stoneTrim', a, b, P - 0.1, P + 0.08, z, z + 0.25, NC);
          lawns.push([a, b]);
        }
        pave('paving', b, Math.min(p + 2, 77), 19.6, 28.4);
        a = p + 2;
      }
      pave('paving', -127, -73, 19.6, 28.4); pave('paving', 77, 127, 19.6, 28.4);
    }
    // the quay: granite wall, coping, bollards and chain
    box('granite', -130, 130, BED - 0.3, P - 0.02, QZ - 0.1, QZ + 1.17); box('stoneTrim', -130, 130, P - 0.02, P + 0.26, QZ - 0.3, QZ + 0.5, NC);      // (2 cm under / 3 cm short of the gangways' top step: never in one plane with it)
    for (let x = -124; x <= 124; x += 8) props.bollard.push({ x, y: P, z: QZ - 0.75 });

    // ================================================================ three pontoon jetties
    for (const cx of [-58, 2, 60]) {
      k.steps(F, 'planks', 'z', QZ + 9.6, -1, cx - 1.6, cx + 1.6, DECK, P - DECK, 8, 1.2, false);       // gangway, climbing from the pontoon up to the quay
      for (const s of [-1, 1]) for (let i = 0; i <= 4; i++) { const z = QZ + 0.4 + i * 2.2, y = P - (i * 2.2 / 9.6) * (P - DECK); pieces.push({ k: 'pole', m: 'metalDark', x: cx + s * 1.62, y: y - 0.2, z, r: 0.04, h: 1.25 }); }
      box('metalDark', cx - 8, cx + 8, WL - 0.6, DECK - 0.12, QZ + 9.2, QZ + 15.2, NC); box('planks', cx - 8, cx + 8, DECK - 0.12, DECK, QZ + 9.2, QZ + 15.2);
      // waiting shelter with a plank back, cargo, a lamp
      const sx = cx + (cx > 0 ? -4.6 : 4.6);
      box('planksDark', sx - 2.4, sx + 2.4, DECK, DECK + 2.1, QZ + 14.3, QZ + 14.45); box('metal', sx - 2.7, sx + 2.7, DECK + 2.45, DECK + 2.53, QZ + 11.6, QZ + 14.8, NC);
      for (const dx of [-2.5, 2.5]) for (const dz of [11.8, 14.6]) pieces.push({ k: 'pole', m: 'metalDark', x: sx + dx, y: DECK, z: QZ + dz, r: 0.05, h: 2.45 });
      box('planks', sx - 1.8, sx + 1.8, DECK, DECK + 0.45, QZ + 13.6, QZ + 14.1);
      crate(cx - (cx > 0 ? -5.6 : 5.6), DECK, QZ + 11, 1.1); crate(cx - (cx > 0 ? -6.4 : 6.4), DECK, QZ + 12.4, 0.9); crate(cx - (cx > 0 ? -5.5 : 5.5), DECK, QZ + 13.6, 1);
      k.pushBoxCollider(cx - (cx > 0 ? -3.2 : 3.2), DECK + 0.5, QZ + 13.9, 1.5, 1.0, 1.1, 0.3, KIND.SAND); props.cargo.push({ x: cx - (cx > 0 ? -3.2 : 3.2), y: DECK, z: QZ + 13.9, yaw: 0.3, w: 1.5, l: 1.1, h: 1.0 });
      for (const dx of [-7.6, 7.6]) for (const dz of [9.6, 14.8]) props.bollard.push({ x: cx + dx, y: DECK, z: QZ + dz });
      pieces.push({ k: 'pole', m: 'metalDark', x: cx, y: DECK, z: QZ + 14.9, r: 0.05, h: 3.2 }); box('lampN', cx - 0.18, cx + 0.18, DECK + 3.1, DECK + 3.25, QZ + 14.7, QZ + 15.05, NC); lamps.push({ x: cx, y: DECK + 2.7, z: QZ + 14.2, i: 1.3 });
      walk.push({ x0: cx - 1.6, x1: cx + 1.6, z0: QZ - 3, z1: QZ + 10 }, { x0: cx - 8, x1: cx + 8, z0: QZ + 9.1, z1: QZ + 15.2 });
    }

    // ================================================================ the front row: club, bank, customs house, hotel, deco block
    // ---- the club (cream stucco, six floors, two cupolas): the long-bar hall on the ground floor
    {
      const x0 = -73, x1 = -50, z0 = -40, z1 = -10, top = YV + 22, C = FL + 4.6;
      buildings.push({ kind: 'club', x: (x0 + x1) / 2, z: -25, yaw: 0, w: x1 - x0, d: 30, y0: YV });
      room('stucco', x0, x1, -28, z1, FL, C, 0.5, { e: [Wn(-68.9), Wn(-66.5), D(-61.5, FL, 1.6, 2.4), Wn(-56.5), Wn(-53)], n: [Wn(-23), D(-16)], s: [Wn(-19)] });      // (the first window stands clear of the camp wall that meets the front at x = -70.6)
      box('stucco', x0, x1, YV, top, z0, -28); box('stucco', x0, x1, C, top, -28, z1);
      box('woodDark', -71, -55, FL, FL + 1.15, -26.7, -26); box('stoneTrim', -71.1, -54.9, FL + 1.15, FL + 1.2, -26.8, -25.9, NC); box('planksDark', -71, -55, FL, FL + 2.3, -27.75, -27.4, NC);
      for (const [x, z] of [[-68, -19], [-63, -15], [-58, -20], [-54, -14.5]]) { box('woodDark', x - 0.55, x + 0.55, FL, FL + 0.78, z - 0.55, z + 0.55); }
      box('planksDark', -72.3, -70.6, FL, FL + 1.2, -15.6, -13.2);                                        // upright piano
      lamp(-66, C - 0.4, -19); lamp(-56, C - 0.4, -19);
      dress(x0, x1, z0, z1, floors(YV + 6.6, 5, 3.1), { head: true });
      for (let x = -69; x <= -54; x += 3) col('stoneTrim', x, z1 + 0.55, YV + 12.2, YV + 18.4, 0.3, false);   // loggia columns on the upper floors
      box('stoneTrim', -70.5, -52.5, YV + 11.9, YV + 12.2, z1, z1 + 0.9, NC); box('stoneTrim', -70.5, -52.5, YV + 18.4, YV + 19, z1, z1 + 0.9, NC);
      cornice('stoneTrim', x0, x1, z0, z1, YV + 5.5, 0.4, 0.3); cornice('stoneTrim', x0, x1, z0, z1, top, 0.7, 0.6);
      for (const x of [x0 + 2.4, x1 - 2.4]) { col('stucco', x, z1 - 2.4, top, top + 3, 1.9, false, 1.9); dome('copper', x, top + 3, z1 - 2.4, 2.0, 2.4); pieces.push({ k: 'pole', m: 'metalDark', x, y: top + 5.2, z: z1 - 2.4, r: 0.05, h: 2 }); }
      box('stoneTrim', -64.5, -58.5, P, FL, z1, z1 + 0.9);
      sign(-61.5, YV + 4.95, z1 + 0.05, 0, 5, 0.7, '浦江总会', 1);
    }
    // ---- the bank (grey granite, colonnade, dome): one great banking hall
    {
      const x0 = -42, x1 = -10, z0 = -40, z1 = -10, top = YV + 24, C = FL + 5.8;
      buildings.push({ kind: 'bank', x: -26, z: -25, yaw: 0, w: 32, d: 30, y0: YV });
      room('granitD', x0, x1, z0, z1, FL, C, 0.5, {
        e: [Wo(-38.5, FL, 1.5, 1.5, 2.8), Wo(-34.5, FL, 1.5, 1.5, 2.8), O(-30, FL, 2.4, 3.6), O(-26, FL, 2.4, 3.6), O(-22, FL, 2.4, 3.6), Wo(-17.5, FL, 1.5, 1.5, 2.8), Wo(-13.5, FL, 1.5, 1.5, 2.8)],
        w: [D(-30), Wo(-22, FL, 1.4, 1.6, 2.2)], s: [Wo(-33, FL, 1.4, 1.6, 2.2), D(-25), Wo(-17, FL, 1.4, 1.6, 2.2)],
      }, 'marbleF');
      box('granite', x0, x1, C, top, z0, z1);
      for (const x of [-36, -28, -24, -16]) for (const z of [-30.5, -19.5]) col('marble', x, z, FL, C, 0.46);
      // tellers' counter (a U open toward the doors), desks behind it
      box('woodDark', -33, -19, FL, FL + 1.12, -34.2, -33.5); box('woodDark', -33.7, -33, FL, FL + 1.12, -34.2, -25); box('woodDark', -19, -18.3, FL, FL + 1.12, -34.2, -25);
      box('marble', -33.8, -18.2, FL + 1.12, FL + 1.18, -34.3, -33.4, NC);
      for (const x of [-25.5, -21.5]) box('planksDark', x - 0.8, x + 0.8, FL, FL + 0.78, -37.6, -36.8);
      box('planksDark', -39.8, -38.2, FL, FL + 0.5, -14.6, -12.2); box('planksDark', -13.8, -12.2, FL, FL + 0.5, -14.6, -12.2);
      // strongroom in the back corner, its round door standing open
      k.wallMulti(F, 'concrete', 'z', -39.5, -34.4, -15.6, FL, C, 0.3, [O(-37, FL, 1.2, 2.2)]); k.wallX(F, 'concrete', -15.75, -10.5, -34.4, FL, C, 0.3);
      pieces.push({ k: 'cyl', m: 'metal', x: -16.5, y: FL + 1.15, z: -36.1, r: 0.95, h: 0.24, tilt: Math.PI / 2, yaw: 0.5, seg: 20 });
      crate(-12.2, FL, -38.2, 0.9); crate(-13.4, FL, -36.2, 0.8);
      lamp(-26, C - 0.5, -25, 1.6); lamp(-36, C - 0.5, -16, 1.2); lamp(-16, C - 0.5, -16, 1.2); lamp(-13, C - 0.6, -37, 0.8);
      // front: steps, bronze lions, a giant order over three floors, attic, dome
      box('stoneTrim', -33, -19, P, FL, z1, z1 + 1.0);
      for (const x of [-33.2, -18.8]) { box('stoneTrim', x - 0.55, x + 0.55, P, P + 0.75, z1 + 0.6, z1 + 2.7); box('bronze', x - 0.32, x + 0.32, P + 0.75, P + 1.3, z1 + 0.9, z1 + 2.5, NC); box('bronze', x - 0.27, x + 0.27, P + 1.15, P + 1.75, z1 + 2.1, z1 + 2.65, NC); }
      box('stoneTrim', -38.5, -13.5, C + 0.2, C + 0.8, z1, z1 + 1.3, NC);
      for (let x = -36.5; x <= -15.4; x += 4.2) col('granite', x, z1 + 0.7, C + 0.8, YV + 18.2, 0.62, false);
      box('stoneTrim', -38.5, -13.5, YV + 18.2, YV + 19.6, z1, z1 + 1.35, NC);
      rows('x', z1, 1, -38.4, -13.6, floors(YV + 8.2, 3, 3.3), { bay: 4.2, w: 1.5, h: 2.1 });
      rows('x', z1, 1, -42, -38.5, floors(YV + 8.2, 4, 3.3), { bay: 3.5 }); rows('x', z1, 1, -13.5, -10, floors(YV + 8.2, 4, 3.3), { bay: 3.5 });
      rows('x', z1, 1, -38.4, -13.6, [YV + 20.4], { bay: 2.1, w: 1.0, h: 1.6 });
      rows('x', z0, -1, x0 + 1, x1 - 1, floors(YV + 8.2, 4, 3.3), {}); rows('z', x0, -1, z0 + 1, z1 - 1, floors(YV + 8.2, 4, 3.3), {}); rows('z', x1, 1, z0 + 1, z1 - 1, floors(YV + 11.5, 3, 3.3), {});
      cornice('stoneTrim', x0, x1, z0, z1, top, 0.8, 0.7);
      col('granite', -26, -18.5, top, top + 4.4, 6.4, false, 6.4); dome('zinc', -26, top + 4.4, -18.5, 6.5, 6.2);
      for (let a = 0; a < 8; a++) put('winDark', 'x', -18.5, 1, -26 + Math.sin(a * 0.785) * 6.42, top + 2.4, Math.cos(a * 0.785) * 6.42 - 0.03, 0.9, 2.2, 0.06);
      col('granite', -26, -18.5, top + 10.4, top + 12.6, 1.1, false, 1.1); dome('zinc', -26, top + 12.6, -18.5, 1.25, 1.3); pieces.push({ k: 'pole', m: 'metalDark', x: -26, y: top + 13.8, z: -18.5, r: 0.06, h: 4.5 });
      sign(-26, YV + 19, z1 + 1.4, 0, 9, 0.8, '汇通银行', 1);
    }
    box('granitD', -10, -8, YV, YV + 4.2, -11, -10.5); box('granitD', -10, -8, YV, YV + 4.2, -40, -39.5);       // the slot between bank and customs house is walled off
    // ---- the customs house (granite, Doric porch, clock tower): hall, a passage to the back street, stairs to a firing floor
    {
      const x0 = -8, x1 = 14, z0 = -40, z1 = -10, top = YV + 30, C = FL + 5.0, U = FL + 5.2, UC = U + 4.2;
      buildings.push({ kind: 'customs', x: 3, z: -25, yaw: 0, w: 22, d: 30, y0: YV });
      room('granitD', x0, x1, -22, z1, FL, C, 0.5, { e: [Wo(-5.2, FL, 1.4, 1.4, 2.4), O(-0.2, FL, 2.2, 3.4), O(3, FL, 2.2, 3.4), O(6.2, FL, 2.2, 3.4), Wo(11.2, FL, 1.4, 1.4, 2.4)], w: [O(3, FL, 2.0, 2.6)] }, 'marbleF');
      box('granite', x0, 1.6, YV, top, z0, -22); box('granite', 4.4, x1, YV, top, z0, -22); box('granite', 1.6, 4.4, FL + 3.0, top, z0, -22);
      box('marbleF', 1.6, 4.4, FL - 0.2, FL, z0, -22); k.wallMulti(F, 'granitD', 'x', 1.6, 4.4, z0 + 0.25, FL, FL + 3.0, 0.5, [D(3)]); k.trimDoor(F, 'x', z0 + 0.25, D(3), -1, 0.5); k.fitting(doors, F, 'x', z0 + 0.25, D(3), -1, KIND.WOOD);
      k.steps(F, 'marble', 'x', 13.2, -1, -21.7, -19.9, FL, U - FL, 26, 0.33, true);                      // stair up along the back of the hall
      box('woodFloor', x0 + 0.5, x1 - 0.5, C, U, -19.9, z1 - 0.5); box('woodFloor', x0 + 0.5, 4.5, C, U, -21.5, -19.9); ring('granitD', x0, x1, -22, z1, C, U, 0.5);
      box('woodDark', 4.5, 13.4, U, U + 0.95, -19.95, -19.85);
      room('granite', x0, x1, -22, z1, U, UC, 0.5, { e: [Wo(-5, U), Wo(-1, U), Wo(3, U), Wo(7, U), Wo(11, U)], s: [Wo(-14.5, U)], n: [Wo(-14.5, U)] }, null);
      box('granite', x0, x1, UC, top, -22, z1);
      box('planksDark', -6.6, -4.2, FL, FL + 1.05, -13.2, -12.4); box('planksDark', 9.8, 12.6, FL, FL + 1.05, -13.2, -12.4); crate(-6.4, U, -20.6, 1); crate(12.2, U, -12, 0.9); crate(-6.5, U, -11.6, 0.8);
      lamp(3, C - 0.4, -16, 1.5); lamp(3, UC - 0.4, -15, 1.2); lamp(3, FL + 2.6, -31, 0.8);
      // porch
      box('stoneTrim', -3.2, 9.2, P, FL, z1, z1 + 2.0);
      for (const x of [-2.2, 1.4, 4.6, 8.2]) col('granite', x, z1 + 1.35, FL, FL + 5.5, 0.56);
      box('stoneTrim', -3.4, 9.4, FL + 5.5, FL + 6.7, z1, z1 + 2.1, NC); pieces.push({ k: 'tri', m: 'stoneTrim', x: 3, y: FL + 6.7, z: z1 + 1.9, w: 12.8, h: 1.9, t: 0.3, yaw: Math.PI / 2 });
      rows('x', z1, 1, x0 + 0.8, x1 - 0.8, floors(YV + 12.2, 5, 3.4), { bay: 3.4, piers: 'granite', pw: 0.6 }); rows('x', z0, -1, x0 + 1, x1 - 1, floors(YV + 5.4, 7, 3.4), {});
      rows('z', x0, -1, z0 + 1, -23, floors(YV + 5.4, 7, 3.4), {}); rows('z', x1, 1, z0 + 1, -23, floors(YV + 5.4, 7, 3.4), {}); rows('z', x1, 1, -21, z1 - 1, floors(YV + 12.2, 5, 3.4), {}); rows('z', x0, -1, -21, z1 - 1, floors(YV + 12.2, 5, 3.4), {});
      cornice('stoneTrim', x0, x1, z0, z1, YV + 10.4, 0.5, 0.4); cornice('stoneTrim', x0, x1, z0, z1, top, 0.8, 0.7);
      // tower: shaft, clock stage, stepped crown
      box('granite', -2, 8, top, top + 17, -21, -11); cornice('stoneTrim', -2, 8, -21, -11, top + 11, 0.5, 0.4); cornice('stoneTrim', -2, 8, -21, -11, top + 17, 0.6, 0.5);
      rows('x', -11, 1, -1.4, 7.4, floors(top + 1.4, 3, 3.1), { bay: 2.9, w: 1.0, h: 1.9 });
      for (const [yaw, cx, cz] of [[0, 3, -10.94], [Math.PI, 3, -21.06], [Math.PI / 2, 8.06, -16], [-Math.PI / 2, -2.06, -16]]) clocks.push({ x: cx, y: top + 14, z: cz, yaw, r: 2.5 });
      box('granite', -1, 7, top + 17.6, top + 21, -20, -12); box('granite', 0.4, 5.6, top + 21, top + 23.6, -18.6, -13.4); pieces.push({ k: 'pyr', m: 'copper', x: 3, y: top + 23.6, z: -16, w: 5.2, h: 3 });
      pieces.push({ k: 'pole', m: 'metalDark', x: 3, y: top + 26.4, z: -16, r: 0.07, h: 7 });
      colliders.push({ t: 0, x: 3, z: -16, y0: top + 17, y1: top + 27, hx: 4, hz: 4, c: 1, s: 0, k: KIND.STONE });
      sign(3, FL + 6.1, z1 + 2.15, 0, 5, 0.7, '海 关', 1);
    }
    // ---- the hotel (red brick banded in white): café below, a room and a balcony above
    {
      const x0 = 22, x1 = 42, z0 = -40, z1 = -10, top = YV + 25, C = FL + 4.0, U = FL + 4.2, UC = U + 3.8;
      buildings.push({ kind: 'hotel', x: 32, z: -25, yaw: 0, w: 20, d: 30, y0: YV });
      room('brick', x0, x1, -26, z1, FL, C, 0.45, { e: [Wn(24.6), Wn(28), D(32, FL, 1.6, 2.4), Wn(36), Wn(39.4)], n: [Wn(-22), D(-16.5), Wn(-12.5)], s: [Wn(-13.5)] });
      box('brick', x0, x1, YV, top, z0, -26);
      k.steps(F, 'woodDark', 'z', -25.6, 1, 22.5, 24.1, FL, U - FL, 21, 0.36, true);
      box('woodFloor', 24.1, x1 - 0.45, C, U, -25.55, z1 - 0.45); box('woodFloor', x0 + 0.45, 24.1, C, U, -18, z1 - 0.45); ring('brick', x0, x1, -26, z1, C, U, 0.45);
      box('woodDark', 24.1, 24.2, U, U + 0.95, -25.6, -18);
      room('brick', x0, x1, -26, z1, U, UC, 0.45, { e: [Wo(25.6, U), O(32, U, 1.8, 2.3), Wo(38.4, U)], n: [Wo(-18, U)], s: [Wo(-13.5, U)] }, null);
      box('brick', x0, x1, UC, top, -26, z1);
      // balcony over the door (also the porch roof)
      box('stoneTrim', 28.4, 35.6, U - 0.22, U, z1, z1 + 1.9); box('metalDark', 28.4, 35.6, U, U + 0.95, z1 + 1.8, z1 + 1.9); box('metalDark', 28.4, 28.5, U, U + 0.95, z1, z1 + 1.9); box('metalDark', 35.5, 35.6, U, U + 0.95, z1, z1 + 1.9);
      for (const x of [28.7, 35.3]) col('stoneTrim', x, z1 + 1.6, P, U - 0.22, 0.2);
      // café: counter, tables, an upright partition
      box('woodDark', 24.8, 31, FL, FL + 1.1, -24.6, -23.9); box('planksDark', 24.8, 31, FL, FL + 2.1, -25.75, -25.5, NC);
      for (const [x, z] of [[27, -14], [30.5, -17.5], [36, -13.5], [38.5, -19], [35, -22.5]]) box('woodDark', x - 0.5, x + 0.5, FL, FL + 0.76, z - 0.5, z + 0.5);
      box('planksDark', 33.2, 33.4, FL, FL + 1.9, -21, -16.5);
      box('planksDark', 26, 28.2, U, U + 0.55, -14, -11.4); box('planksDark', 37, 41, U, U + 0.5, -24.8, -22.8); crate(40.4, U, -12, 0.9);
      lamp(32, C - 0.4, -18, 1.4); lamp(32, UC - 0.4, -17, 1.1);
      dress(x0, x1, z0, z1, floors(YV + 8.9, 5, 3.15), { head: true, trim: 'stoneTrim' });
      rows('x', z0, -1, x0 + 1, x1 - 1, [YV + 5.4], {});
      for (let i = 0; i < 6; i++) cornice('stoneTrim', x0, x1, z0, z1, YV + 8.1 + i * 3.15, 0.24, 0.08);
      cornice('stoneTrim', x0, x1, z0, z1, top, 0.7, 0.6);
      for (const x of [x0 + 2, x1 - 2]) { box('brick', x - 1.8, x + 1.8, top, top + 3, z1 - 3.8, z1 - 0.2, NC); pieces.push({ k: 'pyr', m: 'tile', x, y: top + 3, z: z1 - 2, w: 4.4, h: 2.8 }); }
      sign(32, U + 3.2, z1 + 0.08, 0, 6, 0.8, '滨江饭店', 2); sign(42.9, YV + 6.6, -11, 0, 1.0, 4.2, '咖啡', 3, { v: 1, neon: 1, wx: -0.9 });
    }
    // ---- the deco block under the green pyramid: an arcade right through it, a side passage to Nanking Road, two shops
    {
      const x0 = 54, x1 = 73, z0 = -40, z1 = -10, top = YV + 40, C = FL + 4.2, t = 0.45;
      buildings.push({ kind: 'deco', x: 63.5, z: -25, yaw: 0, w: 19, d: 30, y0: YV });
      box('marbleF', x0 + t, x1 - t, FL - 0.2, FL, z0 + t, z1 - t); ring('granitD', x0, x1, z0, z1, FL - 0.2, FL, t);
      k.wallMulti(F, 'granitD', 'x', x0, x1, z1 - t / 2, FL, C, t, [Wn(57.5), O(63.5, FL, 4.4, 3.7)]); k.trimWin(F, 'x', z1 - t / 2, Wn(57.5), 1, t, false); k.fitting(windows, F, 'x', z1 - t / 2, Wn(57.5), 1, KIND.WOOD);
      k.wallMulti(F, 'granitD', 'x', x0, x1, z0 + t / 2, FL, C, t, [O(63.5, FL, 4.4, 3.7), Wn(69.5)]); k.trimWin(F, 'x', z0 + t / 2, Wn(69.5), -1, t, false); k.fitting(windows, F, 'x', z0 + t / 2, Wn(69.5), -1, KIND.WOOD);
      k.wallMulti(F, 'granitD', 'z', z0, z1, x0 + t / 2, FL, C, t, [O(-25.25, FL, 3.0, 3.2)]); k.wallZ(F, 'granitD', x1 - t / 2, z0, z1, FL, C, t);
      k.wallMulti(F, 'stucco', 'z', z0 + t, z1 - t, 61, FL, C, 0.35, [O(-25.25, FL, 3.2, 3.2), O(-16, FL, 2.0, 2.6)]);       // (partitions stop at the inner face of the outer walls: their ends must not lie in the facade)
      k.wallMulti(F, 'stucco', 'z', z0 + t, z1 - t, 66, FL, C, 0.35, [O(-33, FL, 2.0, 2.6)]);
      box('granite', x0 + t, 60.83, FL, C, z0 + t, -27); k.wallX(F, 'stucco', x0 + t, 61, -23.5, FL, C, 0.3);            // solid behind the side passage; shop A's back wall
      box('granite', 66.17, x1 - t, FL, C, -28, z1 - t);                                                               // solid beside the arcade, north-east
      box('woodDark', 55, 58.6, FL, FL + 1.05, -19.6, -18.9); box('planksDark', 54.6, 55, FL, FL + 2.1, -22.5, -12, NC); crate(59.6, FL, -12.2, 0.9);
      box('woodDark', 67.2, 71.4, FL, FL + 1.05, -34.2, -33.5); box('planksDark', 72.1, 72.5, FL, FL + 2.1, -38.5, -29, NC); crate(71.6, FL, -30, 1); crate(67.4, FL, -38.6, 0.8);
      // shop showcases along the arcade: a board let into the wall here, the frame, glass and bills are the client's (hd/signs.js). Each stands clear of the doorways.
      for (const [at, out, z, w] of [[61.175, 1, -34, 2.8], [61.175, 1, -21.6, 2.8], [61.175, 1, -12.7, 2.6], [65.825, -1, -36.2, 2.4], [65.825, -1, -23.4, 2.4], [65.825, -1, -15.4, 2.4]]) {
        box('woodDark', Math.min(at - out * 0.06, at + out * 0.03), Math.max(at - out * 0.06, at + out * 0.03), FL + 0.9, FL + 2.7, z - w / 2, z + w / 2, NC);
        cases.push({ x: at, z, y0: FL + 0.9, y1: FL + 2.7, w, out });
      }
      lamp(63.5, C - 0.3, -15, 1.3); lamp(63.5, C - 0.3, -25, 1.3); lamp(63.5, C - 0.3, -35, 1.3); lamp(57.5, C - 0.4, -17, 1); lamp(69.5, C - 0.4, -34, 1);
      box('granite', x0, x1, C, top, z0, z1);
      rows('x', z1, 1, x0 + 0.6, x1 - 0.6, floors(YV + 6.3, 10, 3.3), { bay: 2.7, w: 1.1, h: 2.0, piers: 'granite', pw: 0.5, lit: 0.36 });
      rows('x', z0, -1, x0 + 1, x1 - 1, floors(YV + 6.3, 10, 3.3), { bay: 2.7, w: 1.1 }); rows('z', x0, -1, z0 + 1, z1 - 1, floors(YV + 6.3, 10, 3.3), { bay: 2.8, w: 1.1, piers: 'granite', pw: 0.5, lit: 0.36 }); rows('z', x1, 1, z0 + 1, z1 - 1, floors(YV + 6.3, 10, 3.3), { bay: 2.8, w: 1.1 });
      cornice('stoneTrim', x0, x1, z0, z1, YV + 5.3, 0.4, 0.3); cornice('stoneTrim', x0, x1, z0, z1, top, 0.6, 0.4);
      box('granite', 57.5, 69.5, top, top + 7.5, -22, z1); rows('x', z1, 1, 58, 69, floors(top + 1.2, 2, 3.1), { bay: 2.7, w: 1.1, piers: 'granite', pw: 0.5 }); cornice('stoneTrim', 57.5, 69.5, -22, z1, top + 7.5, 0.5, 0.35);
      pieces.push({ k: 'pyr', m: 'copper', x: 63.5, y: top + 8, z: -16, w: 12.6, h: 13.5 }); pieces.push({ k: 'pole', m: 'metalDark', x: 63.5, y: top + 21.3, z: -16, r: 0.07, h: 5 });
      colliders.push({ t: 0, x: 63.5, z: -16, y0: top + 7.5, y1: top + 21, hx: 5, hz: 5, c: 1, s: 0, k: KIND.METAL });
      sign(63.5, FL + 4.6, z1 + 0.06, 0, 6, 0.75, '华安大厦', 1); sign(53.1, YV + 9, -14, 0, 1.1, 5.4, '百货公司', 0, { v: 1, neon: 1, wx: 0.9 });
    }
    // ---- the rest of the front, behind the two camps: solid blocks that keep the wall of facades unbroken
    for (const [x0, x1, h, m, kind] of [[-124, -104, 28, 'stucco', 0], [-100, -78, 26, 'granite', 1], [78, 100, 31, 'granite', 2], [104, 124, 23, 'stucco', 0]]) {
      buildings.push({ kind: 'block', x: (x0 + x1) / 2, z: -25, yaw: 0, w: x1 - x0, d: 30, y0: YV });
      box(m === 'stucco' ? 'stucco' : 'granitD', x0, x1, YV, YV + 5.4, -40, -10); box(m, x0, x1, YV + 5.4, YV + h, -40, -10);
      rows('x', -10, 1, x0 + 1, x1 - 1, [YV + 1.5], { w: 1.6, h: 2.8, lit: 0.15, skip: (c) => Math.abs(c - (x0 + x1) / 2) < 2.95 });      // (not behind the two doors)
      for (const dx of [-1.3, 1.3]) put('planksDark', 'x', -10, 1, (x0 + x1) / 2 + dx, YV + 1.6, 0.05, 1.2, 3.1, 0.1);
      dress(x0, x1, -40, -10, floors(YV + 6.8, Math.floor((h - 7.5) / 3.2), 3.2), { head: kind !== 2, piers: kind ? m : null });
      cornice('stoneTrim', x0, x1, -40, -10, YV + 5.4, 0.4, 0.3); cornice('stoneTrim', x0, x1, -40, -10, YV + h, 0.7, 0.55);
      if (kind === 2) {   // the tall bank with the Chinese roof
        box('granite', x0 + 3, x1 - 3, YV + h, YV + h + 13, -36, -12); rows('x', -12, 1, x0 + 3.5, x1 - 3.5, floors(YV + h + 1.5, 4, 3), { bay: 2.6, w: 1.0, piers: 'granite', pw: 0.45 });
        cornice('stoneTrim', x0 + 3, x1 - 3, -36, -12, YV + h + 13, 0.5, 0.5); pieces.push({ k: 'pyr', m: 'copperB', x: (x0 + x1) / 2, y: YV + h + 13.5, z: -24, w: 19, h: 4.6 });
        colliders.push({ t: 0, x: (x0 + x1) / 2, z: -24, y0: YV + h + 13, y1: YV + h + 18, hx: 7, hz: 9, c: 1, s: 0, k: KIND.STONE });
      } else if (kind === 1) { box('granite', x1 - 5, x1, YV + h, YV + h + 5, -15, -10, NC); dome('zinc', x1 - 2.5, YV + h + 5, -12.5, 2.6, 3); }
      else { box(m, x0 + 4, x1 - 4, YV + h, YV + h + 3.2, -34, -14, NC); cornice('stoneTrim', x0 + 4, x1 - 4, -34, -14, YV + h + 3.2, 0.4, 0.4); }
    }

    // ================================================================ the lilong: the alley quarter behind the big houses
    // (shared/lilong.js lays out and builds the lanes; what stands on Nanking Road is built here)
    {
      const NAMES = ['同福茶庄', '瑞昌钟表', '协和药房', '永丰米号', '德兴面馆', '大东旅社', '华美照相', '鸿运典当', '百乐咖啡', '万国书报', '金鼎烟行', '美亚百货', '天禄茶楼', '沪江布庄', '和记五金', '新光理发', '老宝成银楼', '泰昌南货'];
      const from = drawn, names = { i: 0 };
      lilongBuild(k, { F, box, put, pave, sign, room, D, Wn, lamp, P, FL, NAMES, names, bills, posts, deco });
      let ni = names.i;
      // Nanking Road runs on west between its shop fronts; a barricade closes it a few houses in. The two tall houses that
      // line it there carry the shop fronts, the windows and the signs; the lanes run round their backs.
      const NZ = -63.8, NL = NZ + 90, NM = (-90 + NZ) / 2, st = (NZ - 0.4 + 88) / 7;
      for (const [fx, out] of [[42, 1], [54, -1]]) {
        rows('z', fx, out, -88, NZ - 0.4, [YV + 4.4, YV + 7.3], { bay: 3.4, lit: 0.4 });
        for (const [z, w] of [[-86, 4], [-80.8, 4], [-75.6, 4], [-70.4, 4], [-66.1, 3]]) {
          put('planksDark', 'z', fx, out, z, YV + 1.4, 0.03, w, 2.5, 0.06); sign(fx + out * 0.14, YV + 3.05, z, out * Math.PI / 2, w, 0.5, NAMES[ni++ % NAMES.length], ni % 4);
          if (w > 3) sign(fx + out * 0.75, YV + 5.4, -88 + st * Math.round((z + 2.2 + 88) / st), 0, 0.7, 3.2, NAMES[(ni * 7) % NAMES.length].slice(0, 4), (ni + 2) % 4, { v: 1, neon: 1, wx: -out * 0.75 });      // (the hanging sign: on the pier between two windows of the row above, below the lowest eave)
        }
      }
      for (const [x0, x1, m, top] of [[36, 42, 'brick', YV + 11.0], [54, 62.3, 'plasterY', YV + 11.6]]) {
        const fx = x0 < 42 ? 42 : 54, out = x0 < 42 ? 1 : -1, bx = x0 < 42 ? x0 : x1;
        box(m, x0, x1, YV, top, -90, NZ);
        colliders.push({ t: 0, x: (x0 + x1) / 2, z: NM, y0: top, y1: top + 0.1, hx: (x1 - x0) / 2, hz: NL / 2, c: 1, s: 0, k: KIND.STONE });
        buildings.push({ kind: 'shop', x: (x0 + x1) / 2, z: NM, yaw: 0, w: x1 - x0, d: NL, y0: YV });
        put('stoneTrim', 'z', fx, out, NM, YV + 3.84, 0.06, NL - 0.04, 0.2, 0.12); put('stoneTrim', 'z', fx, out, NM, top - 0.2, 0.16, NL - 0.04, 0.5, 0.32);
        box('slate', x0 - 0.05, x1 + 0.05, top, top + 0.1, -90.05, NZ + 0.05, NC);
        // the end on the main lane and the back on the side lane: windows, a kitchen door, a rain pipe
        rows('x', NZ, 1, x0 + 0.4, x1 - 0.4, [YV + 4.4, YV + 7.3], { bay: 2.8, w: 1.1, h: 1.6, lit: 0.35 });
        put('stoneTrim', 'x', NZ, 1, (x0 + x1) / 2, YV + 3.84, 0.06, x1 - x0 - 0.04, 0.2, 0.12);
        put('planksDark', 'x', NZ, 1, (x0 + x1) / 2 - out * 1.2, YV + 1.08, 0.03, 0.9, 2.1, 0.06); put('stoneTrim', 'x', NZ, 1, (x0 + x1) / 2 - out * 1.2, YV + 2.22, 0.05, 1.2, 0.16, 0.1);
        rows('z', bx, -out, -72.6, NZ - 0.6, [YV + 4.4, YV + 7.3], { bay: 2.8, w: 1.0, h: 1.5, lit: 0.3 });
        put('planksDark', 'z', bx, -out, -68.2, YV + 1.08, 0.03, 0.9, 2.1, 0.06); put('stoneTrim', 'z', bx, -out, -68.2, YV + 2.22, 0.05, 1.2, 0.16, 0.1);
        pieces.push({ k: 'pole', m: 'metalDark', x: bx - out * 0.08, y: YV, z: NZ - 0.3, r: 0.05, h: top - YV - 0.3 });
        bills.push({ kind: 'bill', ax: 'x', at: NZ, out: 1, c: (x0 + x1) / 2 + out * 0.9, y: YV + 1.7, w: 0.6 }, { kind: 'bill', ax: 'x', at: NZ, out: 1, c: (x0 + x1) / 2 + out * 1.62, y: YV + 1.78, w: 0.6 });
      }
      k.addSandbagRow(42.6, -57.5, 47.2, -57.5, 4); k.addSandbagRow(48.8, -57.5, 53.4, -57.5, 4); k.addSandbagRow(46.4, -60, 49.6, -60, 3);
      props.tram.push({ x: 48, y: P, z: -65.6, yaw: 0.06, wreck: 1 }); k.pushBoxCollider(48, P + 1.6, -65.6, 10.2, 3.2, 2.4, 0.06, KIND.METAL);
      // back doors of the front row (west faces)
      for (const [a, b] of [[-124, -104], [-100, -78], [78, 100], [104, 124]]) { put('planksDark', 'x', -40, -1, (a + b) / 2, YV + 1.2, 0.04, 1.3, 2.3, 0.08); }
      // The lanes draw from a stream of their own. This map's stream and the world's are moved on by exactly what the old back
      // street took from them (152 and 70 numbers; the sandbags above are 66 of the 70), so that nothing laid out after this —
      // the trees on the lawns, the Bund's own furniture, the camps — changes when the lanes are redrawn.
      if (drawn - from > 152) throw new Error('bund: the lilong block drew ' + (drawn - from) + ' numbers');
      while (drawn - from < 152) rnd();
      for (let i = 0; i < 4; i++) k.rnd();
    }

    // ================================================================ street furniture, cover, light
    for (const x of [-66, -38, -12, 10, 26, 40, 56, 70]) k.lampPost(x, -6.9, -Math.PI / 2);
    for (const x of [-53, -27, -1, 25, 51]) k.lampPost(x, 17.1, Math.PI / 2);
    for (const x of [-45, -15, 15, 45]) k.lampPost(x, 34.2, Math.PI / 2);
    for (const x of [-106, -84, -52, -21, 4, 24.6, 61.6, 91.2, 107]) k.lampPost(x, -43.5, -Math.PI / 2);        // the lane behind the big houses
    for (const [a, b] of lawns) for (let x = a + 3.2, i = 0; x < b - 2.5; x += 7.6, i++) {
      const z = i % 2 ? 22.2 : 25.9, s = 0.95 + rnd() * 0.3;
      if (Math.abs(x - 16) < 3.2) continue;
      trees.push({ x, y: YV - 0.15, z, type: 1, s, yaw: rnd() * 6.28 }); colliders.push({ t: 1, x, z, r: 0.3 * s, y0: YV - 0.5, y1: YV + 7 * s, k: KIND.WOOD });
    }
    // low stone walls at the lawn corners (something to vault, something to crouch behind)
    for (const [a, b] of lawns) { if (Math.abs((a + b) / 2) > 60) continue; box('granite', a + 0.4, a + 4.6, P, P + 0.95, 19.9, 20.4); box('granite', b - 4.6, b - 0.4, P, P + 0.95, 27.6, 28.1); if (b - a > 20) box('granite', (a + b) / 2 - 2.4, (a + b) / 2 + 2.4, P, P + 0.95, 19.9, 20.4); }
    for (let x = -66; x <= 68; x += 13.5) if (Math.abs(x + 58) > 4 && Math.abs(x - 2) > 4 && Math.abs(x - 60) > 4) { props.bench.push({ x, y: P, z: 33.2, yaw: 0 }); k.pushBoxCollider(x, P + 0.25, 33.2, 1.8, 0.5, 0.5, 0, KIND.WOOD); }
    for (const [x, z, yaw] of [[-20, 30.6, 0], [41, 30.6, 0], [-45, 17.9, Math.PI]]) { props.kiosk.push({ x, y: P, z, yaw }); k.pushBoxCollider(x, P + 1.25, z, 2.3, 2.5, 2.1, yaw, KIND.WOOD); }
    // tram stops: a roof on posts with a boarded back
    for (const x of [-12, 46]) { box('planksDark', x - 3, x + 3, P, P + 2.3, 18.6, 18.75); box('metal', x - 3.3, x + 3.3, P + 2.6, P + 2.68, 16.5, 19, NC); for (const dx of [-3.1, 3.1]) for (const z of [16.7, 18.8]) pieces.push({ k: 'pole', m: 'metalDark', x: x + dx, y: P, z, r: 0.05, h: 2.6 }); box('planks', x - 2.2, x + 2.2, P, P + 0.45, 17.9, 18.4); sign(x, P + 2.95, 16.6, Math.PI, 2.4, 0.4, '电车站', 2); }
    // memorial on the lawn, signal tower at the south end of the promenade
    box('granite', 14.5, 17.5, P, P + 1.0, 22.5, 25.5); box('granite', 15.1, 16.9, P + 1.0, P + 3.6, 23.1, 24.9); box('stoneTrim', 15.45, 16.55, P + 3.6, P + 9, 23.45, 24.55); pieces.push({ k: 'pyr', m: 'stoneTrim', x: 16, y: P + 9, z: 24, w: 1.1, h: 1.3 });
    col('brick', -67, 31.5, P, P + 15, 2.3, true, 2.0); pieces.push({ k: 'ring', m: 'metalDark', x: -67, y: P + 15, z: 31.5, r: 3.0, r2: 1.9, h: 0.22 }); col('stoneTrim', -67, 31.5, P + 15.2, P + 18, 1.5, false, 1.3);
    pieces.push({ k: 'pyr', m: 'copper', x: -67, y: P + 18, z: 31.5, w: 2.6, h: 1.6 }); pieces.push({ k: 'pole', m: 'metalDark', x: -67, y: P + 19.2, z: 31.5, r: 0.09, h: 13 }); box('metalDark', -70.5, -63.5, P + 28, P + 28.12, 31.44, 31.56, NC);
    put('planksDark', 'x', 29.2, -1, -67, P + 1.1, 0.02, 1.0, 2.1, 0.08);
    for (const x of [-36, 22, 52]) { pieces.push({ k: 'pole', m: 'metalDark', x, y: P, z: 29.2, r: 0.07, h: 9 }); colliders.push({ t: 1, x, z: 29.2, r: 0.12, y0: P, y1: P + 9, k: KIND.METAL }); }

    // the roadway: trams, motor cars, rickshaws, cargo off the lighters, sandbagged posts
    const tram = (x, z, yaw, wreck = 0) => { props.tram.push({ x, y: P, z, yaw, wreck }); k.pushBoxCollider(x, P + 1.6, z, 10.2, 3.2, 2.4, yaw, KIND.METAL); };
    const car = (x, z, yaw, c = 0) => { props.car.push({ x, y: P, z, yaw, c }); k.pushBoxCollider(x, P + 0.78, z, 4.5, 1.56, 1.8, yaw, KIND.METAL); };
    const rick = (x, z, yaw) => { props.rickshaw.push({ x, y: P, z, yaw }); colliders.push({ t: 1, x, z, r: 0.62, y0: P, y1: P + 1.15, k: KIND.WOOD }); };
    tram(-31, 3.6, 0); tram(25, 8.6, 0.55, 1);
    // Each camp is a requisitioned stretch of the Bund behind a brick wall; a tram shoved broadside across the road and a
    // couple of cargo stacks stand in front of its gate, so nobody looks (or shoots) straight down the road from camp to camp.
    for (const s of [-1, 1]) {
      const x = s * 70.6;
      box('brick', x - 0.25, x + 0.25, YV, YV + 3.2, -10, 7.3); box('brick', x - 0.25, x + 0.25, YV, YV + 3.2, 18.7, QZ - 0.3);
      for (const z of [7.3, 18.7]) box('stoneTrim', x - 0.45, x + 0.45, YV, YV + 3.8, z - 0.35, z + 0.35);
      box('stoneTrim', x - 0.32, x + 0.32, YV + 3.2, YV + 3.34, -10, 6.95, NC); box('stoneTrim', x - 0.32, x + 0.32, YV + 3.2, YV + 3.34, 19.05, QZ - 0.3, NC);
      sign(x - s * 0.27, YV + 2.2, 3.4, -s * Math.PI / 2, 4.2, 0.7, '军事重地 闲人免进', 2);
      tram(s * 63.5, 12, Math.PI / 2 + s * 0.04); cargo(s * 63.5, 5.4, 0, 2.6, 3, 2.4); cargo(s * 63.5, 18.9, 0, 2.6, 3, 2.4);
      // the back of the camp: a wall with a barred gate on the roadway (beyond it the Bund runs on / the bridge crosses the creek)
      const bx = s * 126.3; box('brick', bx - 0.25, bx + 0.25, YV, YV + 3.2, -10, -1); box('brick', bx - 0.25, bx + 0.25, YV, YV + 3.2, 11, QZ - 0.3); box('planksDark', bx - 0.1, bx + 0.1, YV, YV + 3.0, -1, 11);
      for (const z of [-1, 11]) box('stoneTrim', bx - 0.45, bx + 0.45, YV, YV + 3.8, z - 0.35, z + 0.35);
    }
    car(-36, -4.4, 0.04, 0); car(-15, 14.9, -0.1, 1); car(9, -4.2, 3.2, 2); car(36, 13.6, 3.05, 0); car(59, -3.4, 0.0, 1); car(15.7, -29, 1.57, 1); car(44.3, -46.7, 1.6, 0); car(48, -22, 1.57, 2); car(-48.4, -27, 1.57, 0);
    for (const [x, z, yaw] of [[-39, -8.4, 0.3], [-12, -8.6, 2.8], [15.2, -11.4, 1.4], [40.6, -8.2, 0.2], [66.8, -8.5, 3.0], [-55, 18.2, 1.9], [8, 18.4, 0.2], [-24, -41.6, 0.1], [5.5, -41.0, 3.0], [57.5, -41.0, 0.4], [38, -41.0, 0.2], [84, -41.1, 2.9]]) rick(x, z, yaw);
    cargo(-40, 12.6, 1.5); cargo(-40.6, 9.2, 1.62, 2.6, 3.6, 2.0); cargo(44, 11.2, 1.52); cargo(43.4, 14.6, 1.6, 2.4, 3.2, 1.8); cargo(-2, 10.8, 0.1, 3.2, 5.4, 2.4); cargo(4.4, 12.2, 1.4, 2.4, 3, 1.7);
    cargo(-56, -3.2, 0.05, 2.6, 4.6, 2.2); cargo(52, -2.6, 0.02, 2.8, 5, 2.3); cargo(-8, -2.4, 1.55, 2.6, 4.4, 2.2); cargo(16, 1.2, 0.2, 2.4, 3.6, 2.0);
    cargo(-26, 30.4, 1.5, 2.6, 4.2, 2.1); cargo(24, 30.4, 1.5, 2.6, 4, 2.0); cargo(-48, 30.4, 1.5, 2.4, 3.6, 1.9); cargo(52, 30.4, 1.5, 2.6, 4.4, 2.2);
    cargo(-64, -41.25, 1.6, 2.2, 3.4, 1.9); cargo(68, -42.8, 1.6, 2.2, 3.6, 2.0); cargo(-5, -41.2, 1.6, 2.0, 3.2, 1.8);
    k.addSandbagRow(-52, 8.6, -52, 15.4, 3); k.addSandbagRow(52.5, 8.4, 52.5, 15.2, 3); k.addSandbagRow(-22, -5.4, -22, 0.8, 3); k.addSandbagRow(30, -5.4, 30, 1.2, 3);
    k.addSandbagRow(0, 2.2, 0, 7.8, 3); k.addSandbagRow(5.6, 9.2, 10.8, 9.2, 3); k.addSandbagRow(-46, -39.4, -46, -34, 3); k.addSandbagRow(18, -39.4, 18, -34.2, 3); k.addSandbagRow(46.4, -39.2, 53.4, -39.2, 3);
    k.addSandbagRow(-14, 28.8, -9, 28.8, 3); k.addSandbagRow(33, 28.8, 38, 28.8, 3);
    for (const [x, z, s] of [[-24, -8.6, 1], [-24.1, -7.7, 0.8], [1.2, 3, 1.1], [1.4, 4.2, 0.9], [1.1, 6.6, 0.9], [33, -8.8, 1], [34.1, -8.4, 0.8], [-55.2, 29.6, 1], [-54.6, 30.6, 0.9], [62.8, 29.4, 1], [4.8, 29.6, 1], [5.6, 30.4, 0.9], [-35, -41.2, 1], [26, -41.4, 1], [71.2, -40.7, 0.9], [-58.9, -40.7, 1], [48, -30.5, 1], [47, -31.4, 0.8], [-49, -17, 1], [17.6, -22, 1], [18.8, -22.6, 0.8]]) crate(x, P, z, s);
    for (const [x, z] of [[-23.9, -6.9], [1.3, 5.4], [35, -9.2], [63.4, 30.6], [-61, 30.6], [-36.6, -40.6], [27.3, -47.7], [49.2, -30.2], [16.6, -21.2]]) k.addBarrel(x, z);
    // overhead tram wire posts down the middle of the road
    for (let x = -120; x <= 120; x += 20) { props.pole.push({ x, y: P, z: 5, kind: 'wire' }); colliders.push({ t: 1, x, z: 5, r: 0.11, y0: P, y1: P + 6.5, k: KIND.METAL }); }

    for (const [pts, w] of [[[[-126, 5], [126, 5]], 11], [[[-46, -40], [-46, -10]], 4], [[[18, -40], [18, -10]], 4], [[[48, -64], [48, -10]], 6], [[[-126, 32], [126, 32]], 3.6]]) k.roads.push({ pts, w });
  }

  // Edge of the walkable world on the river side: the quay line, except on the three jetties. (No wall there: shots carry
  // out over the water, people and tanks simply cannot step off.) Nanking Road is closed just behind its barricade.
  const limit = (p, r) => {
    if (p.z < -64.2 && p.x > 41 && p.x < 55) p.z = -64.2;
    const zl = QZ - 0.5 - r;
    if (p.z <= zl) return;
    let best = null, bd = 1e9;
    for (const q of walk) {
      if (q.x1 - q.x0 < 2 * r + 0.3) continue;
      const d = Math.max(q.x0 + r - p.x, p.x - (q.x1 - r), q.z0 - p.z, p.z - (q.z1 - r), 0);
      if (d < bd) { bd = d; best = q; }
    }
    if (best && (bd === 0 || p.z > zl + 0.7)) { p.x = Math.min(Math.max(p.x, best.x0 + r), best.x1 - r); p.z = Math.min(Math.max(p.z, best.z0), best.z1 - r); }
    else p.z = zl;
  };

  // NPC lanes, team 0 camp (south) -> team 1 camp (north): [x, z, half width, hold]
  // (out of the gate, round the tram barricade on its south side — or its north side for the river wall)
  const A = [[-74.5, 13], [-67.6, 12.6, 0.7], [-68.4, 1.6, 0.8], [-60, 0.9, 1.0], [-56, 0.9, 0.9]], Z = [[61, 0.8, 1.4], [68.4, 1.6, 0.8], [67.6, 12.6, 0.7], [74.5, 13]];
  const FUZHOU = [[-46, -8, 1.4], [-44.6, -20, 1.2, 1], [-46, -36, 0.8]], HANKOW = [[18, -36, 0.8], [20.2, -22, 0.9, 1], [18, -8, 1.4]];
  const NANKING = [[47, -36, 1.6], [44.6, -30, 1.2], [45, -14, 1.6, 1], [46, -7, 1.4], [48.6, 1.2, 0.9]];
  // out of the back of the camp by its own cross street, and into the enemy's the same way
  const BACK0 = [[-74.5, 13], [-75.5, -3, 1.2], [-75.5, -24, 1.0, 1], [-75.5, -37, 0.8]], BACK1 = [[102, -37, 0.8], [102, -16, 1.0, 1], [97, -3, 1.4], [88, 6, 1.6]];
  // a way through the lilong from one of its gates to another (shared/lilong.js: lane column a–z, lane row 0–4; seed picks
  // one of the many ways, the last argument sends it round by the back rows)
  const L = (a, b, seed, deep = 0) => lilongRoute(a, b, seed, deep);
  const routes = [
    // the roadway on the bank side
    [...A, [-46, -0.6, 1.2, 1], [-30, -2.4, 1.6], [-22, 1.8, 0.7], [-14, -0.2, 1.0], [-8, 0.6, 0.9, 1], [6, -1, 1.4], [14, -2.2, 1.0], [22, -3.4, 1.2], [30, 2.9, 0.8], [42, -2, 1.8, 1], [52, 1.4, 0.9], ...Z],
    // the roadway on the river side, threading the tram tracks where cargo blocks it
    [...A.slice(0, 3), [-60, 3.2, 1.0], [-52, 6, 1.2], [-40, 6.2, 1.0, 1], [-28, 7.2, 0.9], [-12, 12, 1.4], [-2, 14.8, 0.7, 1], [18, 14.6, 0.9], [30, 12.6, 1.0, 1], [38, 8.6, 1.0], [44, 7, 0.9], [52.5, 6.2, 1.2], [60, 3.2, 1.0], ...Z.slice(1)],
    // along the river wall
    [[-74.5, 13], [-67.6, 13.4, 0.7], [-66.6, 20.6, 0.8], [-63.2, 22.4, 0.8], [-58, 24, 1.2], [-58, 31, 1.2], [-40, 33.4, 1.2, 1], [-8, 33.6, 1.2], [20, 33.6, 1.2, 1], [44, 33.6, 1.2], [60, 31, 1.2], [60, 24, 1.2, 1], [63.4, 22.4, 0.8], [66.6, 20.6, 0.8], [67.6, 13.4, 0.7], [74.5, 13]],
    // up Foochow Road, in at the gate of Fukang Li, through the lanes, out by Hankow Road, the roadway north
    [...A, ...FUZHOU, ...L(['i', 0], ['p', 0], 1), ...HANKOW, [24, -2, 1.2], [30, 2.9, 0.8], [40, 3.2, 1.2], [50, 4.6, 1.4, 1], [58, 4.2, 1.4], ...Z.slice(1)],
    // up Foochow Road, round by the back lanes, out on Nanking Road behind the barricade
    [...A, ...FUZHOU, ...L(['i', 0], ['s', 0], 7, 2), ...NANKING, ...Z],
    // the tram tracks, up Hankow Road, through the lanes, down Nanking Road
    [...A.slice(0, 3), [-60, 3.2, 1.0], [-52, 6, 1.2], [-40, 6.2, 1.0], [-22, 5.8, 1.0, 1], [-8, 0.8, 0.9], [6, -1, 1.2], [14, -2.4, 0.9], ...HANKOW.slice().reverse(), ...L(['p', 0], ['s', 0], 3), ...NANKING, ...Z],
    // out of the back of the camp, the length of the lilong, out through the arcade of the deco block
    [...BACK0, ...L(['f', 0], ['t', 0], 9, 1), [63.5, -37, 0.8], [63.5, -24, 0.9, 1], [63.5, -12, 0.9], [63, -5, 1.2], ...Z],
    // out of the back of the camp, the back lanes from end to end, into the enemy camp from behind
    [...BACK0.slice(0, 2), [-90, -6, 1.4], [-102, -14, 1.0], [-102, -37, 0.8], ...L(['c', 0], ['x', 0], 5, 2), ...BACK1],
  ];

  return {
    campZ: 13, campS: 0.72, build, limit, routes,
    extra: { north: -90, sunYaw: Math.PI, bund: BUND, signs, bills, posts, deco, cases, clocks, lawns, farHeight: bundHeight, water: { z: QZ, level: WL } },
  };
}
