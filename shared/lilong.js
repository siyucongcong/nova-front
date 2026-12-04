// The lilong behind the Bund: the alley quarter west of the row of banks.
//
// Old Shanghai's lane neighbourhoods fill the whole depth between the backs of the big houses (z = -40) and the edge of the
// map: terraces of two-storey shikumen houses, lanes two to four metres wide between them, gate passages under the houses
// that face the cross streets, blind alleys, walled yards, and a few houses one can walk (and shoot) through.
//
// The plan is a grid of unequal cells. Rows run east → west (LILONG.Z are their boundaries): lane rows 0, 2, 4, 6, 8 and
// house rows 1, 3, 5, 7 between them. Columns alternate house column / lane column (LILONG.LANE are the lane columns; the
// wide one is Nanking Road). Each character of LILONG.MAP is one cell:
//   #  built on            .  lane                     g  lane under a house (a gate passage, 过街楼)
//   h  a room to fight in  y / Y  walled yard, its gate on the west / east side
//   ^ / v  blind alley, open at its east / west end    |  lane with a wall across it (row 0)      N  Nanking Road beyond the barricade
// No lane row runs on for more than three houses and no lane column lines up with the next: to get anywhere one turns,
// and turns again. Everything here is collision + pieces, like shared/bund.js, which calls lilongBuild from its build().
import { mulberry32 } from './util.js';

export const LILONG = {
  Z: [-40, -44, -50.8, -53.4, -60.2, -63.8, -70.6, -73, -79.8, -82.4],
  LANE: [[-121.2, -118.8], [-112.2, -109.8], [-103.2, -100.8], [-94.2, -91.8], [-85.2, -82.8], [-76.8, -74.2], [-67.2, -64.8], [-58.2, -55.8], [-47.4, -44.6], [-38.2, -35.8], [-29.2, -26.8], [-20.2, -17.8], [-11.2, -8.8],
    [-1.2, 1.2], [7.8, 10.2], [16.8, 19.2], [25.4, 27.8], [33.6, 36], [42, 54], [62.3, 64.7], [74.2, 76.8], [82.8, 85.2], [91.8, 94.2], [100.8, 103.2], [109.8, 112.2], [118.8, 121.2]],
  //         a b c d e f g h i j k l m n o p q r s t u v w x y z      (lane columns; s is Nanking Road)
  MAP: [
    '#.....#.....#.....#.....#.....#...#.....|.....#.....#',
    '#.#^#g#.h##g##h.#g###.h.#.y##.#ghv#.#.hg#g##h.#g###.#',
    '#...#.....#...g.#.....#.....#.....#...#.g...#.......#',
    '###.#####.##y.#v##h.###g###.#v###.###.####Yg#^##h.###',
    '#.....#.......#.....#.g...#.....#.......#.....#.....#',
    '#.##hg###^#.###.##y.#.##h.#####g##h.#N#.#.##Y.#.###.#',
    '#.....#.....#...#.....#...g.g...#...#N#...#.....#...#',
    '###.##y.###.#g###.##h^#.###.#v##y.###N#####.h####g###',
    '###.g...###...###.......###.......###N#####...###...#',
  ],
  NK: 37,                                   // the column that is Nanking Road
  GATES: { 5: '德安里', 17: '福康里', 31: '永吉里', 47: '同和里' },      // lane names over the passages that face a cross street (column → name)
  WALL: { 40: 72.4 },                       // row 0: where the wall across the lane stands (column → x)
};
const R = LILONG.MAP.length, C = LILONG.MAP[0].length, NK = LILONG.NK;
const X = [-128, ...LILONG.LANE.flat(), 128], Z = LILONG.Z;
const cell = (r, c) => (r < 0 || r >= R || c < 0 || c >= C ? '#' : LILONG.MAP[r][c]);
const isOpen = (ch) => '.g^vyYN|'.includes(ch);           // nothing stands on the ground there
const isSky = (ch) => '.^vyYN|'.includes(ch);             // … nor over it
const isLane = (ch) => '.g^v|'.includes(ch);              // somewhere to walk
// the two houses that line Nanking Road behind the barricade (bund.js builds them: they carry its shop fronts)
const tall = (r, c) => r >= 5 && (c === NK - 1 || c === NK + 1);

/** grid facts for tools and tests */
export const lilongGrid = () => ({ X, Z, R, C, cell, isOpen, isLane });

// ---------------------------------------------------------------- the lanes as a graph (NPC routes)
// Nodes are the crossings (lane column x lane row); a link is a lane between two neighbouring crossings.
const NL = LILONG.LANE.length;
const jx = (l) => (X[2 * l + 1] + X[2 * l + 2]) / 2, jz = (j) => (Z[2 * j] + Z[2 * j + 1]) / 2;
const jOpen = (l, j) => isLane(cell(2 * j, 2 * l + 1));
function links(l, j) {
  const out = [];
  for (const d of [-1, 1]) {
    // along the lane row: the house-column cell between the two crossings must be lane
    const m = l + d;
    if (m >= 0 && m < NL && jOpen(m, j)) { const ch = cell(2 * j, 2 * Math.min(l, m) + 2); if (isLane(ch) && !(ch === '|')) out.push([m, j]); }
    // across a house row: the lane-column cell must be a through lane (not a blind alley)
    const k = j + d;
    if (k >= 0 && k < 5 && jOpen(l, k)) { const ch = cell(2 * Math.min(j, k) + 1, 2 * l + 1); if (ch === '.' || ch === 'g') out.push([l, k]); }
  }
  return out;
}
/**
 * A way through the lanes from crossing a = [column letter, row 0–4] to b, as lane waypoints [x, z, half width, hold].
 * `seed` picks one of the many ways (the link lengths are weighted at random); `deep` > 0 favours the back rows.
 */
export function lilongRoute(a, b, seed = 1, deep = 0) {
  const L = (s) => s.charCodeAt(0) - 97, s = [L(a[0]), a[1]], t = [L(b[0]), b[1]], rnd = mulberry32(seed * 7919 + 13), id = (l, j) => j * NL + l;
  const wt = new Map(), w = (p, q) => { const k = Math.min(id(...p), id(...q)) + ':' + Math.max(id(...p), id(...q)); if (!wt.has(k)) wt.set(k, 0.55 + rnd() * 1.3); return wt.get(k); };
  const dist = new Map([[id(...s), 0]]), from = new Map(), todo = [s];
  while (todo.length) {
    todo.sort((p, q) => dist.get(id(...p)) - dist.get(id(...q)));
    const p = todo.shift();
    if (p[0] === t[0] && p[1] === t[1]) break;
    for (const q of links(...p)) {
      const len = Math.hypot(jx(q[0]) - jx(p[0]), jz(q[1]) - jz(p[1])), bias = 1 + deep * (4 - (p[1] + q[1]) / 2) * 0.5;
      const d = dist.get(id(...p)) + len * w(p, q) * bias;
      if (!dist.has(id(...q)) || d < dist.get(id(...q))) { dist.set(id(...q), d); from.set(id(...q), p); if (!todo.some((o) => o[0] === q[0] && o[1] === q[1])) todo.push(q); }
    }
  }
  const path = []; let p = t;
  while (p) { path.push(p); p = from.get(id(...p)); }
  path.reverse();
  if (path[0][0] !== s[0] || path[0][1] !== s[1]) return [];
  // keep the crossings where the way turns (and the two ends); hold at about every third turn
  const out = []; let turns = 0;
  path.forEach((q, i) => {
    const a0 = path[i - 1], b0 = path[i + 1], turn = !a0 || !b0 || (a0[0] === q[0]) !== (b0[0] === q[0]);
    if (!turn) return;
    out.push([jx(q[0]), jz(q[1]), q[0] === (NK - 1) / 2 ? 2.5 : 0.45, a0 && b0 && ++turns % 3 === 0 ? 1 : 0]);
  });
  return out;
}

// ---------------------------------------------------------------- building it
/**
 * @param k  the world kit (shared/world.js)
 * @param t  bund.js's own helpers: { F, box, put, pave, sign, room, D, Wn, lamp, P, FL, NAMES, names: { i } , bills, posts }
 */
export function lilongBuild(k, t) {
  const { YV, NC, KIND, pieces, colliders, props, buildings, lamps, trees } = k;
  const { F, box, put, pave, sign, room, D, Wn, lamp, P, FL, NAMES, names, bills, posts, deco } = t;
  const rl = mulberry32(k.seed + 1951), pick = (list) => list[(rl() * list.length) | 0];
  const MATS = ['brickG', 'brick', 'brickG', 'plasterY', 'brickG', 'brick', 'plaster'], HS = [6.6, 7.5, 7.0, 8.0];
  const yawOf = (ax, out) => (ax === 'x' ? (out > 0 ? 0 : Math.PI) : (out * Math.PI) / 2);
  const pos = (ax, at, out, c, d) => (ax === 'x' ? [c, at + out * d] : [at + out * d, c]);
  props.vat ||= [];
  const doorsAt = [];                                   // real doorways: nothing is stood in front of them
  const glass = [];                                     // ground-floor windows: nothing tall (a ladder) is leant across them
  const shut = [];                                      // what hangs on the walls at ground level (doors that do not open, sinks): [x, z, half width, ax]
  // where something `half` wide may stand against a wall (ax 'x': it runs along x at z = at) between lo and hi: in one of
  // the gaps between what is on the wall already, never in front of a door; null if there is no room
  const spot = (ax, lo, hi, at, half, tall = false) => {
    const u = (q) => (ax === 'x' ? q[0] : q[1]), v = (q) => (ax === 'x' ? q[1] : q[0]);
    const obs = shut.filter((q) => q[3] === ax && Math.abs(v(q) - at) < 0.5).map((q) => [u(q) - q[2], u(q) + q[2]]);
    for (const q of doorsAt) if (Math.abs(v(q) - at) < 1.3) obs.push([u(q) - 1.15, u(q) + 1.15]);
    if (tall) for (const q of glass) if (q[3] === ax && Math.abs(v(q) - at) < 0.5) obs.push([u(q) - q[2], u(q) + q[2]]);
    obs.push([-1e9, lo + 0.25], [hi - 0.25, 1e9]); obs.sort((a, b) => a[0] - b[0]);
    const gaps = []; let end = obs[0][1];
    for (const [a, b] of obs.slice(1)) { if (a - end >= 2 * half + 0.06) gaps.push([end + half + 0.03, a - half - 0.03]); end = Math.max(end, b); }
    if (!gaps.length) return null;
    const g = gaps[(rl() * gaps.length) | 0], c = g[0] + rl() * (g[1] - g[0]);
    shut.push(ax === 'x' ? [c, at, half, ax] : [at, c, half, ax]);
    return c;
  };

  // ---- things hung on a wall face (ax 'x': the face runs along x at z = at; out: which way it looks)
  const win = (ax, at, out, c, y, w, h, o = {}) => {      // y = sill height
    put(rl() < (o.lit ?? 0.3) ? 'winLit' : 'winDark', ax, at, out, c, y + h / 2, 0.03, w, h, 0.06);
    if (y < YV + 2.4) glass.push([...pos(ax, at, out, c, 0), w / 2 + 0.2, ax]);
    if (o.shut !== false) for (const s of [-1, 1]) put('shutter', ax, at, out, c + s * (w / 2 + 0.3), y + h / 2, 0.05, 0.5, h + 0.05, 0.05);
    put('stoneTrim', ax, at, out, c, y - 0.08, 0.08, w + 0.4, 0.12, 0.16);
  };
  const tri = (m, ax, at, out, c, y, w, h, th) => { const [x, z] = pos(ax, at, out, c, 0.01 + th / 2); pieces.push({ k: 'tri', m, x, y, z, w, h, t: th, yaw: ax === 'x' ? Math.PI / 2 : 0 }); };
  const door = (kind, ax, at, out, c) => { const [x, z] = pos(ax, at, out, c, 0); deco.push({ k: kind, x, y: YV + 0.02, z, yaw: yawOf(ax, out) }); shut.push([x, z, kind === 'skm' ? 0.9 : 0.58, ax]); };      // (the leaves are the client's: gfx/hd/lilong.js)
  // a shikumen: black two-leaf door in a stone frame under a pediment, one step up from the lane
  const skm = (ax, at, out, c, o = {}) => {
    put('planksDark', ax, at, out, c, YV + 1.32, 0.03, 1.26, 2.6, 0.06); door('skm', ax, at, out, c);
    for (const s of [-1, 1]) put('stoneTrim', ax, at, out, c + s * 0.74, YV + 1.3, 0.07, 0.26, 2.6, 0.14);
    put('stoneTrim', ax, at, out, c, YV + 2.76, 0.08, 1.9, 0.32, 0.16);
    if (o.arch) { put('stoneTrim', ax, at, out, c, YV + 3.04, 0.06, 1.5, 0.24, 0.12); put('stoneTrim', ax, at, out, c, YV + 3.24, 0.05, 0.9, 0.16, 0.1); }
    else tri('stoneTrim', ax, at, out, c, YV + 2.92, 1.9, 0.5, 0.12);
    put('stoneTrim', ax, at, out, c, P + 0.02, 0.19, 1.7, 0.08, 0.38);
  };
  // the back of a house: kitchen door, a small barred window with the sink under it, a rain pipe
  const backDoor = (ax, at, out, c) => { put('planksDark', ax, at, out, c, YV + 1.05, 0.03, 0.86, 2.06, 0.06); door('kdoor', ax, at, out, c); put('woodDark', ax, at, out, c, YV + 2.15, 0.05, 1.1, 0.14, 0.1); put('stoneTrim', ax, at, out, c, P + 0.02, 0.14, 1.1, 0.08, 0.28); };
  const sink = (ax, at, out, c) => { shut.push([...pos(ax, at, out, c, 0), 0.45, ax]); put('concrete', ax, at, out, c, YV + 0.74, 0.22, 0.8, 0.26, 0.44); for (const s of [-1, 1]) put('concrete', ax, at, out, c + s * 0.3, YV + 0.32, 0.2, 0.1, 0.6, 0.34); };
  const pipe = (ax, at, out, c, h) => { const [x, z] = pos(ax, at, out, c, 0.08); pieces.push({ k: 'pole', m: 'metalDark', x, y: YV, z, r: 0.045, h }); };
  const wallLamp = (ax, at, out, c, y = YV + 3.05, i = 0.9) => {
    const [x, z] = pos(ax, at, out, c, 0.1), [lx, lz] = pos(ax, at, out, c, 0.62);
    if (ax === 'x') box('lampN', x - 0.25, x + 0.25, y, y + 0.14, z - 0.1, z + 0.1, NC); else box('lampN', x - 0.1, x + 0.1, y - 0.08, y + 0.22, z - 0.1, z + 0.1, NC);      // (hd/lamps.js: a swan neck / a well-glass on a bracket)
    lamps.push({ x: lx, y: y - 0.3, z: lz, i });
  };
  const bill = (kind, ax, at, out, c, y, w) => bills.push({ kind, ax, at, out, c, y, w });
  const course = (ax, at, out, a, b, y = YV + 3.5) => put('stoneTrim', ax, at, out, (a + b) / 2, y, 0.04, b - a - 0.04, 0.16, 0.08);

  // ---- fronts. Each takes one stretch [a, b] of a wall and what is open in front of it (ground / upper floor)
  const bays = (a, b, w = 3.3) => { const n = Math.max(1, Math.round((b - a) / w)), st = (b - a) / n; return Array.from({ length: n }, (_, i) => a + st * (i + 0.5)); };
  let fi = 0;
  const front = (ax, at, out, a, b, h, g, u) => {         // the shikumen side
    const bs = bays(a, b);
    bs.forEach((c, i) => {
      if (g) { skm(ax, at, out, c, { arch: (fi + i) % 3 === 0 }); if (u && (fi + i) % 3 === 1) wallLamp(ax, at, out, bs.length > 1 ? c + (i + 1 < bs.length ? 1 : -1) * (b - a) / bs.length / 2 : c + 1.25); }
      if (u) win(ax, at, out, c, YV + 4.25, 1.1, 1.45);
    });
    if (u) course(ax, at, out, a, b);
    fi++;
  };
  const back = (ax, at, out, a, b, h, g, u) => {          // the kitchen side
    const bs = bays(a, b);
    bs.forEach((c, i) => {
      if (g) { backDoor(ax, at, out, c - 0.62); win(ax, at, out, c + 0.72, YV + 1.55, 0.72, 0.92, { shut: false, lit: 0.2 }); if ((fi + i) % 2 === 0) sink(ax, at, out, c + 0.72); }
      if (u) win(ax, at, out, c + (i % 2 ? -0.3 : 0.3), YV + 4.45, 0.9, 1.2, { shut: (fi + i) % 3 === 0 });
    });
    if (g || u) pipe(ax, at, out, a + 0.22, h - 0.1);
    if (g && u && (fi % 3 === 0)) wallLamp(ax, at, out, (a + b) / 2 + 0.05);
    fi++;
  };
  // a shop front: boarded bays under name boards, a hanging sign, shuttered windows above. skip(c): a real door or window is there
  const shop = (ax, at, out, a, b, h, g, u, skip) => {
    const bs = bays(a, b, 3.5), st = (b - a) / bs.length;
    bs.forEach((c, i) => {
      if (g) {
        if (!skip || !skip(c)) { put('planksDark', ax, at, out, c, YV + 1.4, 0.03, st - 0.9, 2.5, 0.06); put('winDark', ax, at, out, c, YV + 1.6, 0.09, st - 1.9, 1.5, 0.06); }
        put('woodDark', ax, at, out, c, YV + 2.95, 0.12, st - 0.5, 0.5, 0.1);
        const [sx, sz] = pos(ax, at, out, c, 0.2); sign(sx, YV + 2.95, sz, yawOf(ax, out), st - 0.9, 0.42, NAMES[names.i++ % NAMES.length], names.i % 4);
      }
      if (u) {
        for (let y = YV + 4.3; y < YV + h - 1.6; y += 2.9) win(ax, at, out, c, y, 1.1, 1.4);
        if (g && i % 2 === 0 && st > 2.9) {     // the hanging sign stands on the pier between two windows
          const cs = c + st * 0.5 * (i + 1 < bs.length ? 1 : -1), name = NAMES[(names.i * 5 + 3) % NAMES.length].slice(0, 4), o = { v: 1, neon: (names.i + i) % 3 === 0 };
          if (ax === 'x') sign(cs, YV + 5.2, at + out * 0.7, (out * Math.PI) / 2, 0.62, 2.4, name, (names.i + 1) % 4, { ...o, wx: 0.7 });
          else sign(at + out * 0.7, YV + 5.2, cs, 0, 0.62, 2.4, name, (names.i + 1) % 4, { ...o, wx: -out * 0.7 });
        }
      }
    });
    if (g && u && fi % 2 && b - a > 4) put('awning', ax, at, out, (a + b) / 2, YV + 2.55, 0.72, Math.min(b - a - 1.5, 7), 0.06, 1.36);
    fi++;
  };
  const gable = (ax, at, out, a, b, h, g, u) => {         // the end of a terrace on a cross lane
    const c = (a + b) / 2;
    if (u && b - a > 4) win(ax, at, out, c + (fi % 2 ? 0.9 : -0.9), YV + 4.35, 0.9, 1.3, { shut: fi % 2 === 0 });
    if (g && b - a > 4) {
      if (fi % 3 === 0) bill('paint', ax, at, out, c, YV + 2.6, 3.4);
      else if (fi % 3 === 1) { backDoor(ax, at, out, c + 1.4); bill('bill', ax, at, out, c - 0.6, YV + 1.7, 0.6); }
      else { win(ax, at, out, c - 1.2, YV + 1.5, 0.72, 0.92, { shut: false, lit: 0.2 }); bill('bill', ax, at, out, c + 0.9, YV + 1.75, 0.6); bill('bill', ax, at, out, c + 1.62, YV + 1.68, 0.6); }
    }
    fi++;
  };
  const narrow = (ax, at, out, a, b, h, g, u, y = YV + 4.4) => {   // a short stretch: the wall that closes a lane's view
    const c = (a + b) / 2;
    if (u) win(ax, at, out, c, y, 0.8, 1.15, { shut: b - a > 2.9 && fi % 2 === 0 });
    if (g) { if (fi % 3 === 0) bill('paint', ax, at, out, c, YV + 2.0, Math.min(2.2, b - a - 0.3)); else if (fi % 3 === 1) backDoor(ax, at, out, c); else bill('bill', ax, at, out, c + 0.2, YV + 1.72, 0.6); }
    fi++;
  };
  // the mouth of a gate passage: pilasters either side, a band over it that carries the lane's name, a pediment
  const mouth = (ax, at, out, a, b, name, lo = true, hi = true) => {      // lo / hi: is there open lane beside the mouth on that side? (else the wall there is flush: no pilaster, the band stops at the jamb)
    const el = lo ? 0.38 : 0, eh = hi ? 0.38 : 0, c = (a + b) / 2 + (eh - el) / 2, w = b - a + el + eh;
    if (lo) put('stoneTrim', ax, at, out, a - 0.17, YV + 1.6, 0.06, 0.34, 3.2, 0.12);
    if (hi) put('stoneTrim', ax, at, out, b + 0.17, YV + 1.6, 0.06, 0.34, 3.2, 0.12);
    put('stoneTrim', ax, at, out, c, YV + 3.32, 0.07, w, 0.84, 0.14);
    if (name) { const [sx, sz] = pos(ax, at, out, (a + b) / 2, 0.17); sign(sx, YV + 3.34, sz, yawOf(ax, out), b - a - 0.1, 0.6, name, 1); tri('stoneTrim', ax, at, out, c, YV + 3.74, w, 0.62, 0.14); }
    else put('stoneTrim', ax, at, out, c, YV + 3.8, 0.09, w + (lo ? 0.1 : 0) + (hi ? 0.1 : 0), 0.12, 0.18);
  };
  // a flat roof with a coping (the infill between two terraces, a passage over a lane, a shed)
  const flat = (m, x0, x1, z0, z1, top) => box(m, x0 - 0.06, x1 + 0.06, YV + top, YV + top + 0.1, z0, z1, NC);

  // ================================================================ the ground
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const ch = LILONG.MAP[r][c];
    if (c === NK || !isOpen(ch)) continue;
    const yard = ch === 'y' || ch === 'Y';
    let e = c;
    if (!yard) while (e + 1 < C && e + 1 !== NK && isOpen(LILONG.MAP[r][e + 1]) && !'yY'.includes(LILONG.MAP[r][e + 1])) e++;
    pave(yard || r === 4 ? 'paving' : 'cobble', X[c], X[e + 1], Z[r + 1], Z[r]);
    c = e;
  }

  // ================================================================ row 0: the lane behind the big houses, sheds across it
  for (let c = 0, n = 0; c < C; c++) {
    const ch = LILONG.MAP[0][c];
    if (ch === '|') {       // a wall across the lane, its gate bricked up
      const x = LILONG.WALL[c];
      box('brick', x - 0.2, x + 0.2, YV, YV + 3.3, Z[1], Z[0]); box('stoneTrim', x - 0.27, x + 0.27, YV + 3.3, YV + 3.42, Z[1], Z[0], NC);
      for (const s of [-1, 1]) { put('stoneTrim', 'z', x + s * 0.2, s, -42, YV + 1.25, 0.04, 1.5, 2.5, 0.08); put('planksDark', 'z', x + s * 0.2, s, -42, YV + 1.2, 0.1, 1.2, 2.34, 0.05); }
      continue;
    }
    if (ch !== '#' || c === 0 || c === C - 1) continue;
    let e = c; while (e + 1 < C - 1 && LILONG.MAP[0][e + 1] === '#') e++;
    const x0 = X[c], x1 = X[e + 1], h = [3.5, 4.1, 3.8][n % 3], m = ['planksDark', 'brick', 'plasterY', 'brickG'][n % 4];
    box(m, x0, x1, YV, YV + h, Z[1], Z[0]); box('metal', x0 - 0.14, x1 + 0.14, YV + h, YV + h + 0.08, Z[1], Z[0], NC);
    colliders.push({ t: 0, x: (x0 + x1) / 2, z: (Z[0] + Z[1]) / 2, y0: YV + h, y1: YV + h + 0.08, hx: (x1 - x0) / 2, hz: 2, c: 1, s: 0, k: KIND.METAL });
    buildings.push({ kind: 'lilong', x: (x0 + x1) / 2, z: (Z[0] + Z[1]) / 2, yaw: 0, w: x1 - x0, d: Z[0] - Z[1], y0: YV });
    for (const [at, out] of [[x0, -1], [x1, 1]]) {
      backDoor('z', at, out, -42.6);
      win('z', at, out, -41.0, YV + 1.5, 0.72, 0.92, { shut: false, lit: 0.25 });
      if (n % 2) bill('bill', 'z', at, out, -41.75, YV + 1.7, 0.6);
    }
    n++; c = e;
  }

  // ================================================================ the terraces
  const units = [];
  for (const r of [1, 3, 5, 7]) {
    let cur = null;
    for (let c = 0; c < C; c++) {
      const ch = LILONG.MAP[r][c];
      if (!'#hg'.includes(ch) || tall(r, c)) { cur = null; continue; }
      if (cur && (c % 2 === 1 || cur.cells.every((i) => i % 2 === 1))) cur.cells.push(c);
      else { cur = { r, cells: [c] }; units.push(cur); }
    }
  }
  units.forEach((u, ui) => {
    const { r, cells } = u, c0 = cells[0], c1 = cells[cells.length - 1];
    const x0 = (u.x0 = X[c0]), x1 = (u.x1 = X[c1 + 1]), z0 = (u.z0 = Z[r + 1]), z1 = (u.z1 = Z[r]);
    const onNk = c1 === NK - 1 || c0 === NK + 1, h = (u.h = onNk ? 9.4 : HS[ui % 4]), m = (u.m = onNk ? (c0 > NK ? 'plasterY' : 'brick') : MATS[ui % MATS.length]);
    const street = r === 1;                 // the first terrace turns shop fronts to the lane behind the banks
    buildings.push({ kind: street || onNk ? 'shop' : 'lilong', x: (x0 + x1) / 2, z: (z0 + z1) / 2, yaw: 0, w: x1 - x0, d: z1 - z0, y0: YV });
    // ---- the mass, cell by cell: solid, a room with solid above, or solid over a passage
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i], ch = LILONG.MAP[r][c];
      if (ch === 'h') { buildRoom(u, c); continue; }
      if (ch === 'g') {
        box(m, X[c], X[c + 1], YV + 3.0, YV + h, z0, z1);
        for (const z of [z0 + 1.2, z1 - 1.2]) box('woodDark', X[c] - 0.03, X[c + 1] + 0.03, YV + 2.84, YV + 3.02, z - 0.09, z + 0.09, NC);      // beams under the floor
        lamp((X[c] + X[c + 1]) / 2, YV + 2.62, (z0 + z1) / 2, 0.8);
        continue;
      }
      let e = i; while (e + 1 < cells.length && LILONG.MAP[r][cells[e + 1]] === '#') e++;
      box(m, X[c], X[cells[e] + 1], YV, YV + h, z0, z1); i = e;
    }
    k.gableRoof(k.mkFrame((x0 + x1) / 2, (z0 + z1) / 2, 0, YV), 0, YV, ui % 3 ? 'tile' : 'slate', m, x1 - x0 - 0.3, z1 - z0, h, 2.2, 0.3, 0.45);
    // ---- the two long sides
    for (const [dr, at, out] of [[-1, z1, 1], [1, z0, -1]]) for (const c of cells) {
      const ch = LILONG.MAP[r][c], nb = cell(r + dr, c), a = X[c], b = X[c + 1], g = isOpen(nb), up = isSky(nb) || r + dr === 0;      // (row 0: only sheds stand there, lower than the houses)
      if (!g && !up) continue;
      const shopSide = (street && dr < 0) || false;
      if (ch === 'g') { if (g) mouth('x', at, out, a, b, street && dr < 0 ? LILONG.GATES[c] : null, isSky(cell(r + dr, c - 1)), isSky(cell(r + dr, c + 1))); if (up) win('x', at, out, (a + b) / 2, YV + 4.6, 0.9, 1.2, { shut: b - a > 2.5 }); continue; }
      if (ch === 'h') {
        const rm = u.rooms[c], real = (dr < 0 ? rm.e : rm.w);
        if (shopSide) shop('x', at, out, a, b, h, g, up, (x) => real.some((q) => Math.abs(q - x) < 1.9));
        else if (up) { for (const cb of bays(a, b)) win('x', at, out, cb, YV + 4.3, 1.0, 1.35); course('x', at, out, a, b); if (g && real.length) wallLamp('x', at, out, real[0] + 1.05, YV + 2.75); }
        continue;
      }
      if (c % 2) { narrow('x', at, out, a, b, h, g, up); continue; }
      if (shopSide) shop('x', at, out, a, b, h, g, up);
      else if (dr < 0) front('x', at, out, a, b, h, g, up);
      else back('x', at, out, a, b, h, g, up);
    }
    // ---- the two ends
    for (const [nc, at, out] of [[c0 - 1, x0, -1], [c1 + 1, x1, 1]]) {
      const nb = cell(r, nc);
      if (!isSky(nb)) continue;
      const end = LILONG.MAP[r][out < 0 ? c0 : c1];
      if (nc === NK) { const rm = end === 'h' ? u.rooms[out < 0 ? c0 : c1] : null, real = rm ? (out < 0 ? rm.s : rm.n) : []; shop('z', at, out, z0, z1, h, true, true, (z) => real.some((q) => Math.abs(q - z) < 1.9)); continue; }      // Nanking Road: shop fronts
      if (end === 'h') { if (z1 - z0 > 4) win('z', at, out, (z0 + z1) / 2, YV + 4.35, 0.9, 1.3); continue; }
      gable('z', at, out, z0, z1, h, true, true);
    }
  });

  // a room on the ground floor: doors to the lanes in front and behind, a shuttered window, a counter to fight round
  function buildRoom(u, c) {
    const { r, m, h } = u, x0 = X[c], x1 = X[c + 1], z0 = Z[r + 1], z1 = Z[r], cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, tk = 0.4;
    const eo = isOpen(cell(r - 1, c)), wo = isOpen(cell(r + 1, c)), so = isSky(cell(r, c - 1)), no = isSky(cell(r, c + 1));
    const ops = { e: eo ? [D(cx - 1.5), Wn(cx + 1.3, FL, 1.8)] : [], w: wo ? (eo ? [D(cx + 1.5)] : [Wn(cx - 1.4, FL, 1.6), D(cx + 1.5)]) : [], s: so && cell(r, c - 1) !== 'N' ? [Wn(cz + 0.6)] : [], n: no && cell(r, c + 1) !== 'N' ? [Wn(cz - 0.6)] : [] };
    room(m, x0, x1, z0, z1, FL, FL + 3.0, tk, ops);
    box(m, x0, x1, FL + 3.0, YV + h, z0, z1);
    (u.rooms ||= {})[c] = { e: eo ? [cx - 1.5, cx + 1.3] : [], w: wo ? (eo ? [cx + 1.5] : [cx - 1.4, cx + 1.5]) : [], s: ops.s.length ? [cz + 0.6] : [], n: ops.n.length ? [cz - 0.6] : [] };
    if (eo) doorsAt.push([cx - 1.5, z1 + 0.4]); if (wo) doorsAt.push([cx + 1.5, z0 - 0.4]);
    // counter across the room, shelves on a blind wall, a crate, a lamp
    box('woodDark', cx - 2.3, cx + 0.5, FL, FL + 1.05, cz - 0.3, cz + 0.3);
    if (!so) box('planksDark', x0 + tk + 0.02, x0 + tk + 0.34, FL, FL + 2.1, cz - 2.2, cz + 2.2); else if (!no) box('planksDark', x1 - tk - 0.34, x1 - tk - 0.02, FL, FL + 2.1, cz - 2.2, cz + 2.2);      // (solid: a soldier must not stand inside the shelves)
    props.crate.push({ x: cx + 2.1, y: FL, z: cz + (eo ? -1.9 : 1.9), yaw: rl() * 3, s: 0.9 }); k.pushBoxCollider(cx + 2.1, FL + 0.405, cz + (eo ? -1.9 : 1.9), 0.81, 0.81, 0.81, 0, KIND.WOOD);
    lamp(cx - 0.4, FL + 2.7, cz + (eo ? 1.4 : -1.4), 1.1);
  }

  // ================================================================ between the terraces: infill and passages over the lanes
  for (const r of [2, 4, 6, 8]) for (let c = 1, n = r; c < C - 1; c++) {
    const ch = LILONG.MAP[r][c], z0 = Z[r + 1], z1 = Z[r];
    if (ch === 'g') {       // a room built over the lane
      const x0 = X[c], x1 = X[c + 1], top = 5.9, m = MATS[(n + c) % MATS.length];
      box(m, x0, x1, YV + 3.0, YV + top, z0, z1); flat('stoneTrim', x0, x1, z0, z1, top);
      for (const [at, out] of [[x0, -1], [x1, 1]]) { box('woodDark', at - 0.08, at + 0.12, YV + 2.84, YV + 3.03, z0 - 0.05, z1 + 0.05, NC); win('z', at, out, (z0 + z1) / 2, YV + 3.95, Math.min(1.0, z1 - z0 - 1.5), 1.2, { shut: z1 - z0 > 3 }); }
      lamp((x0 + x1) / 2, YV + 2.62, (z0 + z1) / 2, 0.8);
      buildings.push({ kind: 'lilong', x: (x0 + x1) / 2, z: (z0 + z1) / 2, yaw: 0, w: x1 - x0, d: z1 - z0, y0: YV });
      continue;
    }
    if (ch !== '#' || tall(r, c)) continue;
    let e = c; while (e + 1 < C - 1 && LILONG.MAP[r][e + 1] === '#' && !tall(r, e + 1)) e++;
    const x0 = X[c], x1 = X[e + 1], top = 5.0 + (n++ % 3) * 0.3, m = MATS[(n * 3 + r) % MATS.length];
    box(m, x0, x1, YV, YV + top, z0, z1); flat('stoneTrim', x0, x1, z0, z1, top);
    buildings.push({ kind: 'lilong', x: (x0 + x1) / 2, z: (z0 + z1) / 2, yaw: 0, w: x1 - x0, d: z1 - z0, y0: YV });
    if (isSky(cell(r, c - 1))) narrow('z', x0, -1, z0, z1, top, true, true, YV + 3.3);
    if (isSky(cell(r, e + 1))) narrow('z', x1, 1, z0, z1, top, true, true, YV + 3.3);
    c = e;
  }

  // ================================================================ yards and blind alleys
  for (let r = 1; r < R; r += 2) for (let c = 0; c < C; c++) {
    const ch = LILONG.MAP[r][c], x0 = X[c], x1 = X[c + 1], z0 = Z[r + 1], z1 = Z[r], cx = (x0 + x1) / 2;
    if (ch === 'y' || ch === 'Y') {
      const gw = ch === 'y' ? -1 : 1;                           // which side the gate is on (-1 = west)
      for (const s of [-1, 1]) {
        const zw = s < 0 ? z0 + 0.17 : z1 - 0.17;
        if (s === gw) {
          k.wallX(F, 'brickG', x0, cx - 0.85, zw, YV, YV + 2.7, 0.34); k.wallX(F, 'brickG', cx + 0.85, x1, zw, YV, YV + 2.7, 0.34);
          for (const q of [-1, 1]) box('stoneTrim', cx + q * 0.98 - 0.15, cx + q * 0.98 + 0.15, YV, YV + 3.0, zw - 0.23, zw + 0.23, NC);
          box('stoneTrim', cx - 1.2, cx + 1.2, YV + 2.52, YV + 2.86, zw - 0.2, zw + 0.2); doorsAt.push([cx, zw + s * 0.5]);
        } else { k.wallX(F, 'brickG', x0, x1, zw, YV, YV + 2.7, 0.34); bill('paint', 'x', zw + s * 0.17, s, cx, YV + 1.5, 2.2); }
        box('stoneTrim', x0, x1, YV + 2.7, YV + 2.8, Math.max(zw - 0.23, isSky(cell(r + 1, c)) ? -1e9 : z0), Math.min(zw + 0.23, isSky(cell(r - 1, c)) ? 1e9 : z1), NC);
      }
      for (const [nc, xw] of [[c - 1, x0 + 0.17], [c + 1, x1 - 0.17]]) if (isSky(cell(r, nc))) { k.wallZ(F, 'brickG', xw, z0 + 0.34, z1 - 0.34, YV, YV + 2.7, 0.34); box('stoneTrim', xw - 0.23, xw + 0.23, YV + 2.7, YV + 2.8, z0 + 0.34, z1 - 0.34, NC); }
      // a lean-to in the far corner, a water vat, a crate; one yard in two has a tree
      const far = gw < 0 ? z1 - 0.34 : z0 + 0.34, sx = c % 4 ? 1 : -1, lx = cx + sx * ((x1 - x0) / 2 - 1.35);
      box('planksDark', lx - 0.85, lx + 0.85, YV, YV + 2.1, Math.min(far, far + gw * 1.5), Math.max(far, far + gw * 1.5)); box('metal', lx - 1.0, lx + 1.0, YV + 2.1, YV + 2.17, Math.min(far, far + gw * 1.7), Math.max(far, far + gw * 1.7), NC);
      vat(cx - sx * 1.9, far + gw * 0.75); crateAt(cx - sx * 0.6, far + gw * 0.7, 0.9);
      if ((c >> 1) % 2 === 0) { const tz = (z0 + z1) / 2 - gw * 0.9, s = 0.72 + rl() * 0.12; trees.push({ x: cx - sx * 1.5, y: YV - 0.15, z: tz, type: 1, s, yaw: rl() * 6.28 }); colliders.push({ t: 1, x: cx - sx * 1.5, z: tz, r: 0.3 * s, y0: YV - 0.5, y1: YV + 7 * s, k: KIND.WOOD }); }
      props.pole.push({ x: cx, y: YV + 2.5, z: (z0 + z1) / 2, kind: 'laundry', ax: 'x', span: x1 - x0 - 0.5, n: 2, len: 3 });
      posts.push({ x: cx - sx * 0.3, z: (z0 + z1) / 2 + gw * 1.2, fx: 0, fz: gw });
      continue;
    }
    if (ch === '^' || ch === 'v') {
      const s = ch === '^' ? -1 : 1, zw = s < 0 ? z0 + 0.17 : z1 - 0.17;     // the closed end
      k.wallX(F, 'brick', x0, x1, zw, YV, YV + 3.4, 0.34); box('stoneTrim', x0, x1, YV + 3.4, YV + 3.5, zw - 0.22, zw + 0.22, NC);
      bill('paint', 'x', zw - s * 0.17, -s, cx, YV + 1.9, x1 - x0 - 0.5);
      // (the other face of the wall looks on the lane beyond)
      bill('bill', 'x', zw + s * 0.17, s, cx + 0.3, YV + 1.7, 0.6);
      const j = (c * 7 + r) % 3;
      if (j === 0) { crateAt(x0 + 0.62, zw - s * 0.8, 1); crateAt(x0 + 0.6, zw - s * 1.75, 0.8); } else if (j === 1) { vat(x1 - 0.62, zw - s * 0.8); barrel(x0 + 0.5, zw - s * 0.7); } else crateAt(x1 - 0.62, zw - s * 0.8, 0.9);
      posts.push({ x: cx, z: zw - s * 2.4, fx: 0, fz: -s });
    }
  }

  // ================================================================ the last row: houses whose fronts close the quarter, roofs beyond
  for (let c = 0, n = 0; c < C; n++) {
    if (c >= NK - 1 && c <= NK + 1) { c++; continue; }
    let e = c % 2 ? Math.min(C - 1, c + 2) : Math.min(C - 1, c + 1);
    if (e >= NK - 1 && c < NK - 1) e = NK - 2;
    const x0 = X[c], x1 = X[e + 1], h = HS[(n + 2) % 4] + 0.4, m = MATS[(n * 2 + 1) % MATS.length], z0 = -90, z1 = Z[R];
    box(m, x0, x1, YV, YV + h, z0, z1);
    k.gableRoof(k.mkFrame((x0 + x1) / 2, (z0 + z1) / 2, 0, YV), 0, YV, n % 3 ? 'tile' : 'slate', m, x1 - x0 - 0.3, z1 - z0, h, 2.3, 0.3, 0.45);
    buildings.push({ kind: 'lilong', x: (x0 + x1) / 2, z: (z0 + z1) / 2, yaw: 0, w: x1 - x0, d: z1 - z0, y0: YV });
    for (let i = c; i <= e; i++) { const nb = cell(R - 1, i); if (!isOpen(nb)) continue; if (i % 2) narrow('x', z1, 1, X[i], X[i + 1], h, isOpen(nb), isSky(nb)); else front('x', z1, 1, X[i], X[i + 1], h, true, isSky(nb)); }
    c = e + 1;
  }
  for (let a = -128, i = 0; a < 128; i++) {      // out of reach: mass and tiles
    const w = 17 + ((i * 29) % 9), b = Math.min(128, a + w);
    if (!(a < 54 && b > 42)) {
      const h = 7.6 + ((i * 17) % 3) * 0.8, m = MATS[(i + 2) % MATS.length], cx = (a + b) / 2, d = 8.4, rise = 2.4, ang = Math.atan2(rise, d / 2), sl = Math.hypot(d / 2 + 0.3, ((d / 2 + 0.3) * rise) / (d / 2)), fr = k.mkFrame(cx, -94.6, 0, YV);
      box(m, a + 0.3, b - 0.3, YV, YV + h, -98.8, -90.4, NC);
      for (const sg of [-1, 1]) { k.addBox(fr, i % 2 ? 'tile' : 'slate', 0, h + rise - ((d / 2 + 0.3) / 2) * (rise / (d / 2)) + 0.07, (sg * (d / 2 + 0.3)) / 2, b - a - 0.2, 0.14, sl, { tilt: sg * ang, collide: false }); pieces.push({ k: 'tri', m, x: cx + sg * ((b - a) / 2 - 0.45), y: YV + h, z: -94.6, w: d, h: rise, t: 0.3, yaw: 0 }); }
    }
    a = b;
  }

  // ================================================================ what stands in the lanes
  function crateAt(x, z, s = 1) { props.crate.push({ x, y: P, z, yaw: rl() * 3, s }); k.pushBoxCollider(x, P + 0.45 * s, z, 0.9 * s, 0.9 * s, 0.9 * s, 0, KIND.WOOD); }
  function barrel(x, z) { props.barrel.push({ x, y: YV, z, yaw: rl() * 6.28, s: 1 }); colliders.push({ t: 1, x, z, r: 0.34, y0: YV - 0.2, y1: YV + 0.92, k: KIND.METAL }); }
  function vat(x, z) { props.vat.push({ x, y: P, z, yaw: rl() * 6.28, s: 0.92 + rl() * 0.2 }); colliders.push({ t: 1, x, z, r: 0.47, y0: YV - 0.2, y1: YV + 0.95, k: KIND.STONE }); }
  const clutter = (kind, x, z, yaw) => deco.push({ k: kind, x, y: P, z, yaw });
  const KINDS = ['stove', 'pots', 'stool', 'ladder', 'tub', 'broom', 'pots', 'bike'], HALF = { stove: 0.55, pots: 0.72, stool: 0.7, ladder: 0.32, tub: 0.62, broom: 0.5, bike: 0.95 };      // (how much wall each takes)
  // lane rows: something to duck behind against one wall in about half the stretches, washing overhead, odds and ends
  for (const r of [0, 2, 4, 6, 8]) for (let c = 1; c < C - 1; c++) {
    const ch = LILONG.MAP[r][c], x0 = X[c], x1 = X[c + 1], z0 = Z[r + 1], z1 = Z[r], w = z1 - z0;
    if (!isLane(ch) || c === NK) continue;
    if (c % 2) {            // a crossing: a lamp on one corner, a place to hold
      if (r > 0 && (c + r) % 4 !== 1) { const sx = (c >> 1) % 2 ? 1 : -1, sz = (r >> 1) % 2 ? 1 : -1, nb = cell(r + sz, c + sx); if (nb === '#' || nb === 'h') wallLamp('x', sz > 0 ? z0 : z1, sz, sx > 0 ? x1 + 0.45 : x0 - 0.45, YV + 3.1, 1.0); }
      continue;
    }
    if (ch === '|') continue;
    const side = rl() < 0.5 ? -1 : 1, zs = side < 0 ? z0 : z1, roll = rl();
    const wallOk = !isOpen(cell(r + (side < 0 ? 1 : -1), c));       // a wall to stand things against
    if (r === 0) {          // (the lane behind the banks is furnished by bund.js: carts, cargo, lamp posts)
      if (ch !== 'g') props.pole.push({ x: (x0 + x1) / 2, y: YV + 4.7 + rl() * 0.5, z: (z0 + z1) / 2, kind: 'laundry', ax: 'z', span: w - 0.2, n: 3, len: Math.min(5, x1 - x0 - 1) });
      continue;
    }
    if (wallOk && roll < 0.66) {      // between the doors, never in front of one
      const zo = zs - side * 0.58, two = roll >= 0.2 && roll < 0.28 || roll >= 0.55, x = spot('x', x0, x1, zs, two ? 1.05 : roll < 0.47 ? 0.55 : 0.75);
      if (x === null) { /* no room on this stretch */ }
      else if (roll < 0.2) vat(x, zo); else if (roll < 0.28) { crateAt(x - 0.48, zo, 1); crateAt(x + 0.5, zo - side * 0.02, 0.8); } else if (roll < 0.36) crateAt(x, zo, 1); else if (roll < 0.47) barrel(x, zs - side * 0.46);
      else if (roll < 0.55 && w > 3) { props.rickshaw.push({ x, y: P, z: zs - side * 0.75, yaw: side > 0 ? 0.08 : 3.2 }); colliders.push({ t: 1, x, z: zs - side * 0.75, r: 0.62, y0: P, y1: P + 1.15, k: KIND.WOOD }); }
      else if (roll >= 0.55) { vat(x - 0.5, zo); crateAt(x + 0.52, zo, 0.85); }
    }
    // odds and ends that only dress the lane (drawn by the client, nothing collides): against the other wall, and
    // against this one where nothing was stood
    for (const sd of [-side, side]) {
      const zw = sd < 0 ? z0 : z1;
      if (isOpen(cell(r + (sd < 0 ? 1 : -1), c)) || (sd === side && (roll < 0.66 || rl() < 0.5))) continue;
      for (const kind of [pick(KINDS), pick(['broom', 'stove', 'tub', 'ladder'])]) { const x2 = spot('x', x0, x1, zw, HALF[kind], kind === 'ladder'); if (x2 !== null) { clutter(kind, x2, zw - sd * 0.28, sd < 0 ? 0 : Math.PI); break; } }
    }
    if (ch !== 'g' && rl() < 0.75) props.pole.push({ x: (x0 + x1) / 2, y: YV + 4.5 + rl() * 0.6, z: (z0 + z1) / 2, kind: 'laundry', ax: 'z', span: w - 0.2, n: 2 + ((rl() * 2) | 0), len: Math.min(4.6, x1 - x0 - 1.2) });
  }
  // lane columns between two rows: washing strung across, a pot or a stool by the wall
  for (const r of [1, 3, 5, 7]) for (let c = 1; c < C - 1; c += 2) {
    const ch = LILONG.MAP[r][c];
    if (c === NK || !'.^v'.includes(ch)) continue;
    const x0 = X[c], x1 = X[c + 1], z0 = Z[r + 1], z1 = Z[r];
    if (rl() < 0.8) props.pole.push({ x: (x0 + x1) / 2, y: YV + 4.4 + rl() * 0.7, z: (z0 + z1) / 2, kind: 'laundry', ax: 'x', span: x1 - x0 - 0.1, n: 3, len: 4.2 });
    if (ch === '.' && rl() < 0.6) {
      const sd = rl() < 0.5 ? -1 : 1, xw = sd < 0 ? x0 : x1, kind = pick(['pots', 'stool', 'broom', 'tub', 'stove']), z = isOpen(cell(r, c + sd)) ? null : spot('z', z0, z1, xw, HALF[kind]);
      if (z !== null) clutter(kind, xw - sd * 0.28, z, sd < 0 ? Math.PI / 2 : -Math.PI / 2);
    }
  }
  // places an NPC may hold: the crossings from which two lanes can be watched
  for (let j = 1; j < 5; j++) for (let l = 0; l < NL; l++) {
    if (l === (NK - 1) / 2 || !jOpen(l, j)) continue;
    const ls = links(l, j); if (ls.length < 2 || (l * 3 + j) % 3 === 0) continue;
    const q = ls[(l + j) % ls.length];
    posts.push({ x: jx(l), z: jz(j), fx: Math.sign(jx(q[0]) - jx(l)), fz: Math.sign(jz(q[1]) - jz(j)) });
  }
  // the minimap: lanes drawn as narrow streets
  for (let r = 0; r < R; r += 2) for (let c = 1; c < C - 1; c++) { if (!isLane(LILONG.MAP[r][c]) || c === NK) continue; let e = c; while (e + 1 < C - 1 && e + 1 !== NK && isLane(LILONG.MAP[r][e + 1])) e++; k.roads.push({ pts: [[X[c], (Z[r] + Z[r + 1]) / 2], [X[e + 1], (Z[r] + Z[r + 1]) / 2]], w: (Z[r] - Z[r + 1]) / 2 }); c = e; }
  for (let r = 1; r < R; r += 2) for (let c = 1; c < C - 1; c += 2) if (isLane(LILONG.MAP[r][c]) && c !== NK) k.roads.push({ pts: [[(X[c] + X[c + 1]) / 2, Z[r] + 1], [(X[c] + X[c + 1]) / 2, Z[r + 1] - 1]], w: (X[c + 1] - X[c]) / 2 });
}
