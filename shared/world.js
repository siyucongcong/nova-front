// Deterministic battlefield generation + collision / ray queries.
// The same code runs on the server (NPC navigation, line of sight, hit validation)
// and in the browser (rendering, local movement prediction, shot tracing).

import { clamp, lerp, smoothstep, mulberry32, fbm, vnoise } from './util.js';
import { bundSetup } from './bund.js';

export const WORLD = { W: 260, D: 180, HW: 130, HD: 90, NX: 261, NZ: 181, SEED: 77031, BASE_X: 98 };
const { HW, HD, NX, NZ, BASE_X } = WORLD;
export const BOUND_X = HW - 5, BOUND_Z = HD - 5;
export const KIND = { DIRT: 0, WOOD: 1, STONE: 2, METAL: 3, SAND: 4, GLASS: 5 };
const CELL = 8, GX = Math.ceil(WORLD.W / CELL), GZ = Math.ceil(WORLD.D / CELL);

export const roadZ = (x) => 5 * Math.sin((x * Math.PI) / BASE_X);   // centre line of the main street
// Supply depot (the tank bays) of each camp, in the camp's own frame — r: metres to the right of the camp's axis, f: metres
// toward the enemy. bay = centre of the inner bay, gap = spacing of the two bays, angle = how far they are toed in toward the
// main street (radians).
export const DEPOT = { bay: [-13.5, 14], gap: 6.6, angle: 0.5934 };

// Analytic terrain (before the pond / shell holes). Also used for the far, non-playable country beyond the edge.
export function rawHeight(x, z, seed = WORLD.SEED) {
  // gently rolling farmland; the village itself and both camps stand on one level shelf
  const h = (fbm(x / 110 + 40, z / 110 + 40, 4, seed) - 0.5) * 5.2 + (fbm(x / 30, z / 30, 3, seed + 7) - 0.5) * 1.2;
  let k = smoothstep(1.0, 1.55, Math.max(Math.abs(x) / 72, Math.abs(z) / 47));
  for (const bx of [-BASE_X, BASE_X]) k = Math.min(k, smoothstep(34, 54, Math.hypot(x - bx, z)));
  return lerp(1.2, h, k);
}

export function createWorld(seed = WORLD.SEED, map = 'village') {
  // Everything is laid out from one stream of random numbers. The camps (below) switch to a stream of their own while they are
  // built — see there — so `rnd` goes through a pointer.
  const rndMain = mulberry32(seed);
  let rndNow = rndMain;
  const rnd = () => rndNow();
  const VILLAGE = map !== 'bund';            // which battlefield: the village, or the Shanghai Bund (shared/bund.js)
  const H = new Float32Array(NX * NZ);      // base heights (later: final heights)
  const carve = new Float32Array(NX * NZ);  // depth removed by cellars, the pond and shell holes
  const berm = new Float32Array(NX * NZ);   // raised rims
  const mud = new Float32Array(NX * NZ);    // 0 = grass, 1 = bare churned earth
  const ug = new Float32Array(NX * NZ);     // depth of roofed underground rooms (cellars, tunnel): not part of the surface
  const idx = (ix, iz) => iz * NX + ix;

  for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) H[idx(ix, iz)] = rawHeight(ix - HW, iz - HD, seed);

  const sample = (arr, x, z) => {
    const fx = clamp(x + HW, 0, NX - 1.001), fz = clamp(z + HD, 0, NZ - 1.001);
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, i = iz * NX + ix;
    return (arr[i] * (1 - tx) + arr[i + 1] * tx) * (1 - tz) + (arr[i + NX] * (1 - tx) + arr[i + NX + 1] * tx) * tz;
  };
  const heightAt = (x, z) => sample(H, x, z);
  const mudAt = (x, z) => sample(mud, x, z);
  // ground level as seen from above: the terrain, but closed over cellars and tunnels (vehicles, effects and spawns use this)
  const surfaceAt = (x, z) => sample(H, x, z) + sample(ug, x, z);

  // Iterate grid cells in a world-space rectangle.
  const forCells = (x0, z0, x1, z1, fn) => {
    const a = clamp(Math.floor(x0 + HW), 0, NX - 1), b = clamp(Math.ceil(x1 + HW), 0, NX - 1);
    const c = clamp(Math.floor(z0 + HD), 0, NZ - 1), d = clamp(Math.ceil(z1 + HD), 0, NZ - 1);
    for (let iz = c; iz <= d; iz++) for (let ix = a; ix <= b; ix++) fn(ix - HW, iz - HD, iz * NX + ix);
  };
  const distSeg = (px, pz, ax, az, bx, bz) => {
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
    const t = l2 > 0 ? clamp(((px - ax) * vx + (pz - az) * vz) / l2, 0, 1) : 0;
    return Math.hypot(px - ax - vx * t, pz - az - vz * t);
  };

  // ---------------------------------------------------------------- roads: bare-earth streets (the square and forecourts are paved further down)
  const YV = 1.2;                         // level of the village shelf and of both camps
  const roads = [];                       // { pts: [[x, z], ...], w: half width }
  if (VILLAGE) { const main = []; for (let i = 0; i <= 24; i++) { const x = -76 + (152 * i) / 24; main.push([x, roadZ(x)]); } roads.push({ pts: main, w: 3.3 }); }
  if (VILLAGE) roads.push({ pts: [[0, -80], [0, 80]], w: 2.7 }, { pts: [[-66, -42], [66, -42]], w: 2.5 }, { pts: [[-66, 42], [66, 42]], w: 2.5 }, { pts: [[-66, -42], [-66, 42]], w: 2.5 }, { pts: [[66, -42], [66, 42]], w: 2.5 });
  // signed distance to the nearest street edge (negative on the street)
  const roadDist = (x, z) => {
    let d = 1e9;
    for (const r of roads) for (let i = 0; i + 1 < r.pts.length; i++) d = Math.min(d, distSeg(x, z, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]) - r.w);
    return d;
  };
  if (VILLAGE) for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) {
    const d = roadDist(ix - HW, iz - HD);
    if (d < 2) mud[idx(ix, iz)] = 0.64 * (1 - smoothstep(-0.9, 1.7, d));
  }
  const trenches = [];                    // (none in the village: kept so older clients / tools keep working)
  const nearTrench = () => false;

  // ---------------------------------------------------------------- structures
  const pieces = [];     // static geometry pieces rendered by the client
  const colliders = [];
  const sandbags = [];   // instanced bags
  const props = { crate: [], barrel: [], hedgehog: [], stump: [], wire: [], bush: [], log: [], hay: [], woodpile: [], fence: [], telepole: [], wreck: [], truck: [], howitzer: [], ammo: [], tire: [], net: [], duck: [], sign: [], cart: [], mast: [], depot: [] };
  const buildings = [];  // { kind, x, z, yaw, w, d, y0 } — footprints for the minimap, yards and scatter
  const forecourts = []; // { x, z, r } — ground in front of a wide doorway that yard fences must leave open
  const fires = [];      // burning wrecks: { x, y, z, s }
  const sites = [];      // {x,z,r} keep-out circles for vegetation / craters

  const mkFrame = (cx, cz, yaw, y0) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return { x: (lx, lz) => cx + lx * c + lz * s, z: (lx, lz) => cz - lx * s + lz * c, yaw, y0 };
  };
  const pushBoxCollider = (x, y, z, sx, sy, sz, yaw, k) => {
    colliders.push({ t: 0, x, z, y0: y - sy / 2, y1: y + sy / 2, hx: sx / 2, hz: sz / 2, c: Math.cos(yaw), s: Math.sin(yaw), k });
  };
  const MAT_KIND = { brick: KIND.STONE, planks: KIND.WOOD, planksDark: KIND.WOOD, woodFloor: KIND.WOOD, woodDark: KIND.WOOD, shingle: KIND.WOOD, stone: KIND.STONE, concrete: KIND.STONE, metal: KIND.METAL, metalDark: KIND.METAL, canvas: KIND.SAND, glass: KIND.METAL };
  const addBox = (fr, m, lx, ly, lz, sx, sy, sz, o = {}) => {
    const x = fr.x(lx, lz), z = fr.z(lx, lz), y = fr.y0 + ly, yaw = fr.yaw + (o.rot || 0);
    pieces.push({ k: 'box', m, x, y, z, sx, sy, sz, yaw, tilt: o.tilt || 0 });
    if (o.collide !== false) pushBoxCollider(x, y, z, sx, sy, sz, yaw, MAT_KIND[m] ?? KIND.STONE);
  };
  const wallX = (fr, m, x0, x1, lz, y0, y1, t) => { if (x1 - x0 > 0.02 && y1 - y0 > 0.02) addBox(fr, m, (x0 + x1) / 2, (y0 + y1) / 2, lz, x1 - x0, y1 - y0, t); };
  const wallZ = (fr, m, lx, z0, z1, y0, y1, t) => { if (z1 - z0 > 0.02 && y1 - y0 > 0.02) addBox(fr, m, lx, (y0 + y1) / 2, (z0 + z1) / 2, t, y1 - y0, z1 - z0); };
  // every opening cut in a wall is noted (world.openings) with whether it was given a frame: the renderer dresses the bare ones
  const openings = [], opKey = (fr, ax, at, o) => [ax, fr.x(0, 0), fr.z(0, 0), fr.yaw, at, o.a, o.b, o.y0].map((v) => (typeof v === 'number' ? v.toFixed(3) : v)).join(','), trimmed = new Set();
  const noteOpening = (fr, m, ax, at, t, o) => {
    const c = (o.a + o.b) / 2, lx = ax === 'x' ? c : at, lz = ax === 'x' ? at : c;
    openings.push({ key: opKey(fr, ax, at, o), x: fr.x(lx, lz), z: fr.z(lx, lz), y0: fr.y0 + o.y0, y1: fr.y0 + o.y1, w: o.b - o.a, t, yaw: fr.yaw + (ax === 'x' ? 0 : Math.PI / 2), m });
  };
  const wallXOpen = (fr, m, x0, x1, lz, y0, y1, t, o) => {
    if (!o) return wallX(fr, m, x0, x1, lz, y0, y1, t);
    noteOpening(fr, m, 'x', lz, t, o);
    wallX(fr, m, x0, o.a, lz, y0, y1, t); wallX(fr, m, o.b, x1, lz, y0, y1, t);
    wallX(fr, m, o.a, o.b, lz, y0, o.y0, t); wallX(fr, m, o.a, o.b, lz, o.y1, y1, t);
  };
  const wallZOpen = (fr, m, lx, z0, z1, y0, y1, t, o) => {
    if (!o) return wallZ(fr, m, lx, z0, z1, y0, y1, t);
    noteOpening(fr, m, 'z', lx, t, o);
    wallZ(fr, m, lx, z0, o.a, y0, y1, t); wallZ(fr, m, lx, o.b, z1, y0, y1, t);
    wallZ(fr, m, lx, o.a, o.b, y0, o.y0, t); wallZ(fr, m, lx, o.a, o.b, o.y1, y1, t);
  };
  const flattenPad = (cx, cz, r) => {
    const target = heightAt(cx, cz);
    forCells(cx - r - 6, cz - r - 6, cx + r + 6, cz + r + 6, (x, z, i) => {
      const d = Math.hypot(x - cx, z - cz);
      H[i] = lerp(target, H[i], smoothstep(r, r + 5, d));
      mud[i] = Math.max(mud[i], 0.55 * (1 - smoothstep(r - 1, r + 3, d)));
    });
    sites.push({ x: cx, z: cz, r: r + 1 });
    return target;
  };
  const addCrate = (x, z, yaw, s = 1) => {
    const y = heightAt(x, z);
    props.crate.push({ x, y, z, yaw, s });
    pushBoxCollider(x, y + 0.45 * s, z, 0.9 * s, 0.9 * s, 0.9 * s, yaw, KIND.WOOD);
  };
  const addBarrel = (x, z) => {
    const y = heightAt(x, z);
    props.barrel.push({ x, y, z, yaw: rnd() * 6.28, s: 1 });
    colliders.push({ t: 1, x, z, r: 0.34, y0: y - 0.2, y1: y + 0.92, k: KIND.METAL });
  };

  function addTower(cx, cz, yaw) {
    const fr = mkFrame(cx, cz, yaw, heightAt(cx, cz));
    const s = 1.5, P = 4.2;
    sites.push({ x: cx, z: cz, r: 4 });
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      addBox(fr, 'woodDark', a * s, P / 2, b * s, 0.26, P, 0.26);
      addBox(fr, 'woodDark', a * s, P + 1.25, b * s, 0.14, 2.3, 0.14, { collide: false });
    }
    addBox(fr, 'woodFloor', 0, P + 0.08, 0, 3.7, 0.16, 3.7);
    for (const a of [-1, 1]) {
      addBox(fr, 'planks', 0, P + 0.66, a * 1.8, 3.7, 1.0, 0.1);
      addBox(fr, 'planks', a * 1.8, P + 0.66, 0, 0.1, 1.0, 3.7);
    }
    addBox(fr, 'shingle', 0, P + 2.5, 0, 4.4, 0.14, 4.4);
    for (const a of [-0.3, 0.3]) addBox(fr, 'woodDark', a, P / 2, s + 0.25, 0.08, P, 0.08, { collide: false });
    for (let y = 0.35; y < P; y += 0.4) addBox(fr, 'woodDark', 0, y, s + 0.25, 0.6, 0.05, 0.05, { collide: false });
  }

  function addSandbagRow(x0, z0, x1, z1, layers) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1) return;
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len, yaw = Math.atan2(-uz, ux);
    for (let l = 0; l < layers; l++) {
      for (let p = (l & 1 ? 0.36 : 0); p < len; p += 0.72) {
        const x = x0 + ux * p, z = z0 + uz * p;
        sandbags.push({ x, y: heightAt(x, z) + 0.13 + l * 0.25, z, yaw: yaw + (rnd() - 0.5) * 0.16 });
      }
    }
    for (let p = 0; p < len; p += 3) {
      const l = Math.min(3, len - p), mx = x0 + ux * (p + l / 2), mz = z0 + uz * (p + l / 2);
      const g = heightAt(mx, mz), top = g + layers * 0.25 + 0.04;
      pushBoxCollider(mx, (g - 0.4 + top) / 2, mz, l, top - (g - 0.4), 0.52, yaw, KIND.SAND);
    }
  }

  // ---------------------------------------------------------------- village building kit
  const lamps = [];      // night lights { x, y, z, i }: street lamps and lit rooms — the client lights the world around them after dusk
  const under = { y: 0, rects: [], lamps: [] };   // roofed underground rooms: the client darkens them and lights them from their own lamps
  const NC = { collide: false };
  // Breakable fittings. A door blocks movement and shots until it has been shot to pieces, a window pane until the first
  // round: each owns a thin collider that breakDoor / breakWindow switch off (every query below skips colliders flagged `off`).
  const doors = [], windows = [];
  const fitting = (list, fr, ax, at, o, out, kind) => {
    const c = (o.a + o.b) / 2, lx = ax === 'x' ? c : at, lz = ax === 'x' ? at : c, w = o.b - o.a, h = o.y1 - o.y0;
    const x = fr.x(lx, lz), z = fr.z(lx, lz), y = fr.y0 + (o.y0 + o.y1) / 2, yaw = fr.yaw + (ax === 'x' ? 0 : Math.PI / 2), cy = Math.cos(fr.yaw), sy = Math.sin(fr.yaw);
    pushBoxCollider(x, y, z, w, h, 0.07, yaw, kind);
    const col = colliders[colliders.length - 1], it = { i: list.length, x, y, z, yaw, w, h, col, nx: out * (ax === 'x' ? sy : cy), nz: out * (ax === 'x' ? cy : -sy), broken: false };
    if (list === doors) col.door = it.i; else col.win = it.i;
    list.push(it);
  };
  const slab = (fr, m, x0, x1, z0, z1, top, th = 0.3) => { if (x1 - x0 > 0.05 && z1 - z0 > 0.05) addBox(fr, m, (x0 + x1) / 2, top - th / 2, (z0 + z1) / 2, x1 - x0, th, z1 - z0); };
  const carveRect = (x0, z0, x1, z1, depth) => forCells(x0 - 1, z0 - 1, x1 + 1, z1 + 1, (x, z, i) => {
    if (x < x0 || x > x1 || z < z0 || z > z1) return;
    carve[i] = Math.max(carve[i], depth); ug[i] = Math.max(ug[i], depth); berm[i] = 0; mud[i] = 1;
  });
  // a wall with any number of openings [{ a, b, y0, y1 }] (sorted along the wall, not overlapping)
  const wallMulti = (fr, m, ax, lo, hi, at, y0, y1, t, ops) => {
    // (wallX* take the run first and the wall's position second, wallZ* the other way round)
    const seg = (a, b, o) => (ax === 'x' ? wallXOpen(fr, m, a, b, at, y0, y1, t, o) : wallZOpen(fr, m, at, a, b, y0, y1, t, o));
    if (!ops || !ops.length) return seg(lo, hi, null);
    let p = lo;
    ops.forEach((o, i) => {
      const end = i + 1 < ops.length ? (o.b + ops[i + 1].a) / 2 : hi;
      seg(p, end, o);
      p = end;
    });
  };
  // flight of n steps climbing along local x ('x') or z ('z') from u0 in direction dir; solid underneath, or floating treads
  const steps = (fr, m, ax, u0, dir, v0, v1, yb, rise, n, run = 0.38, solid = true) => {
    const h = rise / n, v = (v0 + v1) / 2;
    for (let i = 0; i < n; i++) {
      const u = u0 + dir * (i + 0.5) * run, top = yb + (i + 1) * h, sy = solid ? (i + 1) * h : 0.2, y = top - sy / 2;
      if (ax === 'x') addBox(fr, m, u, y, v, run, sy, v1 - v0); else addBox(fr, m, v, y, u, v1 - v0, sy, run);
    }
  };
  // Window and door furniture. Rule for everything hung on a wall: no face may lie in the same plane as a wall face it
  // overlaps (two surfaces in one plane flicker). So a frame is let 2 cm into the wall face, stands 7 cm proud of it and laps
  // 1.5 cm over the edge of the opening; `t` is the thickness of the wall it hangs on.
  const LIP = 0.015;
  const trimPut = (fr, ax, at, c, out) => (m, du, ya, yb, n0, n1, su) => {
    const y = (ya + yb) / 2, dn = (n0 + n1) / 2, sy = yb - ya, sn = n1 - n0;
    if (ax === 'x') addBox(fr, m, c + du, y, at + out * dn, su, sy, sn, NC); else addBox(fr, m, at + out * dn, y, c + du, sn, sy, su, NC);
  };
  // frame, sill and (optionally) open shutters — the opening itself stays clear so it reads as something to climb through
  const trimWin = (fr, ax, at, o, out, t, shut = true) => {
    trimmed.add(opKey(fr, ax, at, o));
    const c = (o.a + o.b) / 2, half = (o.b - o.a) / 2, f = t / 2, ya = o.y0 + LIP, yb = o.y1 - LIP, put = trimPut(fr, ax, at, c, out);
    put('woodDark', 0, yb, o.y1 + 0.1, f - 0.02, f + 0.07, half * 2 + 0.3);                 // head
    put('woodDark', 0, o.y0 - 0.065, ya, f - 0.02, f + 0.15, half * 2 + 0.4);               // sill
    for (const s of [-1, 1]) {
      put('woodDark', s * (half + 0.0375), ya, yb, f - 0.02, f + 0.07, 0.105);              // jambs
      if (shut) put('shutter', s * (half + 0.36), o.y0 - 0.05, o.y1 + 0.05, f - 0.01, f + 0.04, 0.5);
    }
  };
  // frame and threshold. step: a stone doorstep outside (ground-floor doors); otherwise just a timber sill (doors on to a balcony)
  const trimDoor = (fr, ax, at, o, out, t, step = true) => {
    trimmed.add(opKey(fr, ax, at, o));
    const c = (o.a + o.b) / 2, half = (o.b - o.a) / 2, f = t / 2, yb = o.y1 - LIP, put = trimPut(fr, ax, at, c, out);
    put('woodDark', 0, yb, o.y1 + 0.12, f - 0.02, f + 0.07, half * 2 + 0.34);
    for (const s of [-1, 1]) put('woodDark', s * (half + 0.0525), o.y0, yb, f - 0.02, f + 0.07, 0.135);
    // the threshold runs right through the doorway (1.5 cm proud of the floor, so it hides the joint between floor and wall)
    if (step) put('stone', 0, o.y0 - 0.35, o.y0 + LIP, -f - 0.03, f + 0.75, half * 2 + 0.5);
    else put('woodDark', 0, o.y0 - 0.05, o.y0 + LIP, -f - 0.03, f + 0.05, half * 2 + 0.3);
  };
  // gable end: a solid triangular prism standing exactly on its wall (same thickness, both faces flush with the wall's),
  // with stepped collision underneath the roof line
  const gableEnd = (fr, yaw, y0, m, lx, d, H1, rise, t, kind = KIND.STONE) => {
    pieces.push({ k: 'tri', m, x: fr.x(lx, 0), y: y0 + H1, z: fr.z(lx, 0), w: d, h: rise, t, yaw });
    for (let k = 0; k < 3; k++) pushBoxCollider(fr.x(lx, 0), y0 + H1 + (rise * (k + 0.5)) / 4, fr.z(lx, 0), t, rise / 4, d * (1 - (k + 1) / 4), yaw, kind);
  };
  // gable roof with the ridge along local x; the stepped boxes keep it walkable for anyone who jumps up there
  const gableRoof = (fr, yaw, y0, m, wallM, w, d, H1, rise, t, ov = 0.5, kind = KIND.STONE) => {
    const hw = w / 2, hd = d / 2, ang = Math.atan2(rise, hd), run = hd + ov, slope = Math.hypot(run, (run * rise) / hd), n = Math.max(4, Math.round(hd / 1.1));
    for (const sg of [-1, 1]) {
      addBox(fr, m, 0, H1 + rise - (run / 2) * (rise / hd) + 0.07, (sg * run) / 2, w + 2 * ov, 0.14, slope, { tilt: sg * ang, collide: false });
      for (let k = -1; k < n; k++) {
        const zc = k < 0 ? hd + ov / 2 : hd * (1 - (k + 0.5) / n), top = H1 + (rise * (hd - zc)) / hd + 0.12, depth = k < 0 ? ov : hd / n;
        pushBoxCollider(fr.x(0, sg * zc), y0 + top - 0.25, fr.z(0, sg * zc), w + 2 * ov, 0.5, depth, yaw, kind);
      }
      gableEnd(fr, yaw, y0, wallM, sg * hw, d, H1, rise, t, kind);
      addBox(fr, 'woodDark', 0, H1 - (ov * rise) / hd + 0.02, sg * (run + 0.02), w + 2 * ov + 0.04, 0.16, 0.05, NC);            // eaves board
      for (const sx of [-1, 1]) addBox(fr, 'woodDark', sx * (hw + ov), H1 + rise - (run / 2) * (rise / hd) + 0.02, (sg * run) / 2, 0.06, 0.2, slope, { tilt: sg * ang, collide: false });
    }
    addBox(fr, 'woodDark', 0, H1 + rise + 0.1, 0, w + 2 * ov + 0.06, 0.16, 0.3, NC);
  };
  // a course of trim round the OUTSIDE of a rectangular shell (never a full block: that would show indoors as a fake floor / ceiling)
  const band = (fr, m, hw, hd, y, h, out = 0.09) => {
    for (const s of [-1, 1]) { addBox(fr, m, 0, y, s * (hd + out / 2), hw * 2 + out * 2, h, out, NC); addBox(fr, m, s * (hw + out / 2), y, 0, out, h, hd * 2, NC); }
  };
  const lampAt = (fr, lx, ly, lz, i = 1) => { addBox(fr, 'lampN', lx, ly, lz, 0.3, 0.14, 0.3, NC); addBox(fr, 'metalDark', lx, ly + 0.3, lz, 0.03, 0.5, 0.03, NC); lamps.push({ x: fr.x(lx, lz), y: fr.y0 + ly - 0.3, z: fr.z(lx, lz), i }); };
  const stoneWall = (x0, z0, x1, z1, h = 1.1, gaps = 0.1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 3)), yaw = Math.atan2(-(z1 - z0), x1 - x0);
    for (let i = 0; i < n; i++) {
      if (rnd() < gaps) continue;
      const a = (i + 0.5) / n, x = lerp(x0, x1, a), z = lerp(z0, z1, a), hh = h * (0.84 + rnd() * 0.28);
      addBox(mkFrame(x, z, yaw, heightAt(x, z)), 'stone', 0, hh / 2 - 0.15, 0, len / n + 0.04, hh + 0.3, 0.42);
    }
  };
  const lampPost = (x, z, yaw = 0) => {
    const y = heightAt(x, z), fr = mkFrame(x, z, yaw, y);
    pieces.push({ k: 'pole', m: 'metalDark', x, y, z, r: 0.07, h: 4.3 });
    addBox(fr, 'metalDark', 0, 0.25, 0, 0.3, 0.5, 0.3, NC); addBox(fr, 'metalDark', 0.45, 4.25, 0, 1.0, 0.07, 0.07, NC);
    addBox(fr, 'metalDark', 0.9, 4.16, 0, 0.5, 0.1, 0.4, NC); addBox(fr, 'lampN', 0.9, 4.06, 0, 0.36, 0.12, 0.28, NC);
    colliders.push({ t: 1, x, z, r: 0.14, y0: y - 0.2, y1: y + 4.3, k: KIND.METAL });
    lamps.push({ x: fr.x(0.9, 0), y: y + 3.6, z: fr.z(0.9, 0), i: 1.5 });
    sites.push({ x, z, r: 0.8 });
  };

  // ---- village house: one storey, a front and a back door, a partition and furniture to fight around
  function addHouse(cx, cz, yaw, w, d, o = {}) {
    // WB: the walls start 10 cm below the floor, sunk into the top of the plinth, so no slot shows under them from outside
    const wall = o.wall || 'plaster', roofM = o.roof || 'tile', H0 = 0.2, WB = 0.1, H1 = o.h || 2.9, rise = o.rise || d * 0.27, t = 0.3, hw = w / 2, hd = d / 2;
    const timber = wall === 'planks' || wall === 'planksDark', wk = timber ? KIND.WOOD : KIND.STONE;
    const y0 = flattenPad(cx, cz, Math.hypot(w, d) / 2 + (o.pad ?? 1.2)), fr = mkFrame(cx, cz, yaw, y0);
    buildings.push({ kind: o.kind || 'house', x: cx, z: cz, yaw, w, d, y0 });
    addBox(fr, 'stone', 0, -0.22, 0, w + 0.56, 0.7, d + 0.56, NC);
    addBox(fr, 'woodFloor', 0, 0.1, 0, w - 0.1, 0.2, d - 0.1);
    const slots = (len) => { const n = Math.max(1, Math.round((len - 1.4) / 2.9)); return Array.from({ length: n }, (_, i) => -len / 2 + (len * (i + 0.5)) / n); };
    const mk = (cs, di, wide) => cs.map((c, i) => (i === di ? { a: c - 0.62, b: c + 0.62, y0: H0, y1: 2.2, door: 1 } : { a: c - (wide ? 1.05 : 0.6), b: c + (wide ? 1.05 : 0.6), y0: wide ? 0.95 : 1.1, y1: 2.15 }));
    const fs = slots(w), ss = slots(d), fd = o.fd ?? (fs.length >> 1), bd = o.bd ?? (fs.length > 1 ? fs.length - 1 - fd === fd ? 0 : fs.length - 1 - fd : -1);
    const sides = [['x', -hd, mk(fs, fd, o.shop), -1], ['x', hd, mk(fs, bd), 1], ['z', -hw, mk(ss, -1), -1], ['z', hw, mk(ss, -1), 1]];
    for (const [ax, at, ops, out] of sides) {
      wallMulti(fr, wall, ax, ax === 'x' ? -hw : -hd, ax === 'x' ? hw : hd, at, WB, H1, t, ops);
      for (const op of ops) if (op.door) { trimDoor(fr, ax, at, op, out, t); fitting(doors, fr, ax, at, op, out, KIND.WOOD); } else { trimWin(fr, ax, at, op, out, t, false); fitting(windows, fr, ax, at, op, out, KIND.WOOD); }
      addBox(fr, 'woodDark', ax === 'x' ? 0 : at + out * 0.17, H1 + 0.02, ax === 'x' ? at + out * 0.17 : 0, ax === 'x' ? w + 0.36 : 0.06, 0.14, ax === 'x' ? 0.06 : d + 0.36, NC);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(fr, wall === 'brick' || wall === 'stone' ? 'stone' : 'woodDark', sx * hw, (WB + H1 + 0.03) / 2, sz * hd, 0.36, H1 + 0.03 - WB, 0.36, NC);
    gableRoof(fr, yaw, y0, roofM, wall, w, d, H1, rise, t, 0.5, wk);
    addBox(fr, 'brick', hw * 0.42, H1 + rise + 0.25, d * 0.12, 0.7, 1.5, 0.7); addBox(fr, 'stone', hw * 0.42, H1 + rise + 1.04, d * 0.12, 0.86, 0.1, 0.86, NC);
    // partition between the living room and the bedroom
    let px = hw;
    if (fs.length >= 2) {
      const k = Math.min(fs.length - 2, Math.max(fd, 0)); px = (fs[k] + fs[k + 1]) / 2;
      wallZOpen(fr, wall, px, -hd, hd, H0, H1, 0.2, { a: hd * 0.25 - 0.55, b: hd * 0.25 + 0.55, y0: H0, y1: 2.15 });
      addBox(fr, 'planksDark', px + 1.2, 0.45, hd - 0.75, 1.9, 0.5, 0.95); addBox(fr, 'canvas', px + 1.2, 0.76, hd - 0.75, 1.8, 0.14, 0.86, NC);   // bed
      addBox(fr, 'planksDark', px + 0.37, 1.15, -hd + 1.3, 0.5, 1.9, 1.1);                                                                      // cupboard
    }
    const rx = (-hw + px) / 2;
    addBox(fr, 'planks', rx, 0.62, 0.3, 1.5, 0.84, 0.8); for (const s of [-1, 1]) addBox(fr, 'woodDark', rx + s * 0.5, 0.43, 1.05, 0.34, 0.46, 0.34, NC);   // table + stools
    addBox(fr, 'metalDark', -hw + 0.55, 0.65, -hd + 0.55, 0.7, 0.9, 0.6); addBox(fr, 'metalDark', -hw + 0.4, 2.0, -hd + 0.4, 0.14, 1.9, 0.14, NC);                // stove + flue
    lampAt(fr, rx, H1 - 0.2, 0, 1);
    if (o.shop) for (const op of sides[0][2]) if (!op.door) {     // counters behind the shop windows, awnings over them
      const c = (op.a + op.b) / 2;
      addBox(fr, 'planks', c, 0.58, -hd + 0.75, 2.1, 0.76, 0.6); addBox(fr, 'awning', c, 2.5, -hd - 0.85, 2.7, 0.06, 1.7, { tilt: -0.3, collide: false });
    } else { const dc = fs[fd]; addBox(fr, 'woodDark', dc - 0.95, 1.22, -hd - 1.25, 0.1, 2.44, 0.1, NC); addBox(fr, 'woodDark', dc + 0.95, 1.22, -hd - 1.25, 0.1, 2.44, 0.1, NC); addBox(fr, roofM, dc, 2.6, -hd - 0.62, 2.3, 0.07, 1.5, { tilt: -0.26, collide: false }); }
    return fr;
  }

  // town house: the ground floor is a room you can fight through, the storeys above are shuttered and solid —
  // they are there to close the plaza in and cut the long views across the village
  function addTownhouse(cx, cz, yaw, w, d, floors, o = {}) {
    const wall = o.wall || 'plaster', H0 = 0.2, WB = 0.1, FH = 3.1, t = 0.34, hw = w / 2, hd = d / 2, top = H0 + FH * floors, G = H0 + FH - 0.25;
    const y0 = flattenPad(cx, cz, Math.hypot(w, d) / 2 + 1.2), fr = mkFrame(cx, cz, yaw, y0);
    buildings.push({ kind: 'townhouse', x: cx, z: cz, yaw, w, d, y0 });
    addBox(fr, 'stone', 0, -0.22, 0, w + 0.56, 0.7, d + 0.56, NC); addBox(fr, 'woodFloor', 0, 0.1, 0, w - 0.1, 0.2, d - 0.1);
    const slots = (len) => { const n = Math.max(1, Math.round((len - 1.4) / 3)); return Array.from({ length: n }, (_, i) => -len / 2 + (len * (i + 0.5)) / n); };
    const fs = slots(w), ss = slots(d);
    const mk = (cs, di) => cs.map((c, i) => (i === di ? { a: c - 0.65, b: c + 0.65, y0: H0, y1: 2.25, door: 1 } : { a: c - 0.7, b: c + 0.7, y0: 1.1, y1: 2.3 }));
    const blind = o.blind || '';      // sides that stand against a neighbour: no openings there ('b' back, 'l' left = -x, 'r' right = +x)
    for (const [ax, at, ops, out] of [['x', -hd, mk(fs, fs.length >> 1), -1], ['x', hd, blind.includes('b') ? [] : mk(fs, 0), 1], ['z', -hw, blind.includes('l') ? [] : mk(ss, -1), -1], ['z', hw, blind.includes('r') ? [] : mk(ss, -1), 1]]) {
      wallMulti(fr, wall, ax, ax === 'x' ? -hw : -hd, ax === 'x' ? hw : hd, at, WB, G, t, ops);
      for (const op of ops) if (op.door) { trimDoor(fr, ax, at, op, out, t); fitting(doors, fr, ax, at, op, out, KIND.WOOD); } else { trimWin(fr, ax, at, op, out, t, false); fitting(windows, fr, ax, at, op, out, KIND.WOOD); }
    }
    slab(fr, 'woodFloor', -hw, hw, -hd, hd, H0 + FH, 0.25);
    addBox(fr, 'planksDark', -hw + 1.9, 0.75, hd - 1.5, 3.0, 1.1, 0.7); addBox(fr, 'planks', hw * 0.4, 0.62, -hd * 0.25, 1.5, 0.84, 0.8); addBox(fr, 'planksDark', hw - 0.5, 1.15, hd - 1.4, 0.5, 1.9, 1.6);
    lampAt(fr, 0, G - 0.2, 0, 1.2);
    // (o.hidden(x, z): a neighbour stands there — no shuttered window is hung where it would end up inside the house next door)
    for (const [ax, at, cs, out] of [['x', -hd, fs, -1], ['x', hd, fs, 1], ['z', -hw, ss, -1], ['z', hw, ss, 1]]) {
      if (ax === 'x') wallX(fr, wall, -hw, hw, at, G, top, t); else wallZ(fr, wall, at, -hd, hd, G, top, t);
      for (let f = 1; f < floors; f++) for (const c of cs) {
        if (o.hidden && (ax === 'x' ? o.hidden(fr.x(c, at + out * 0.5), fr.z(c, at + out * 0.5)) : o.hidden(fr.x(at + out * 0.5, c), fr.z(at + out * 0.5, c)))) continue;
        const op = { a: c - 0.6, b: c + 0.6, y0: H0 + FH * f + 1.0, y1: H0 + FH * f + 2.25 }, my = (op.y0 + op.y1) / 2;
        trimWin(fr, ax, at, op, out, t, false);
        if (ax === 'x') addBox(fr, 'shutter', c, my, at + out * (t / 2 + 0.02), 1.2, 1.25, 0.05, NC); else addBox(fr, 'shutter', at + out * (t / 2 + 0.02), my, c, 0.05, 1.25, 1.2, NC);
      }
    }
    for (let f = 1; f <= floors; f++) band(fr, 'stone', hw + t / 2, hd + t / 2, H0 + FH * f - 0.1, 0.18, 0.07);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(fr, 'stone', sx * hw, (WB + top + 0.03) / 2, sz * hd, 0.44, top + 0.03 - WB, 0.44, NC);
    gableRoof(fr, yaw, y0, o.roof || 'tile', wall, w, d, top, o.rise || d * 0.3, t);
    addBox(fr, 'brick', hw * 0.5, top + d * 0.3 + 0.3, d * 0.1, 0.8, 1.8, 0.8);
  }

  // open-fronted shed: posts, a plank back wall and a mono-pitch roof
  function addShed(cx, cz, yaw, w, d) {
    const y0 = flattenPad(cx, cz, Math.hypot(w, d) / 2 + 0.8), fr = mkFrame(cx, cz, yaw, y0), hw = w / 2, hd = d / 2;
    buildings.push({ kind: 'shed', x: cx, z: cz, yaw, w, d, y0 });
    wallX(fr, 'planksDark', -hw, hw, hd, 0, 2.3, 0.14); wallZ(fr, 'planksDark', -hw, -hd * 0.2, hd, 0, 2.4, 0.14); wallZ(fr, 'planksDark', hw, -hd * 0.2, hd, 0, 2.4, 0.14);
    for (let x = -hw; x <= hw + 0.01; x += w / Math.max(2, Math.round(w / 3))) addBox(fr, 'woodDark', x, 1.45, -hd, 0.18, 2.9, 0.18);
    addBox(fr, 'shingle', 0, 2.68, 0, w + 0.7, 0.12, d + 0.9, { tilt: -Math.atan2(0.6, d), collide: false });
    pushBoxCollider(fr.x(0, 0), y0 + 2.62, fr.z(0, 0), w + 0.7, 0.5, d + 0.9, yaw, KIND.WOOD);
    return fr;
  }

  // Timber barn out in the fields, built to the same rules as the village houses: board-and-batten walls sunk into a stone
  // footing, a framed doorway wide enough for a cart with two sliding doors pushed open along their rail, a loft vent in
  // each gable. (ridge along local x, doorway in the -z wall)
  function addBarn(cx, cz, yaw, w, d) {
    const y0 = flattenPad(cx, cz, Math.hypot(w, d) / 2 + 1.5), fr = mkFrame(cx, cz, yaw, y0);
    const t = 0.24, f = t / 2, H0 = 0.2, WB = 0.1, H1 = 3.7, rise = 2.5, hw = w / 2, hd = d / 2, wall = 'planksDark', dw = 1.7, dh = 3.0, WD = 'woodDark';
    buildings.push({ kind: 'barn', x: cx, z: cz, yaw, w, d, y0 });
    forecourts.push({ x: fr.x(0, -hd - 1.8), z: fr.z(0, -hd - 1.8), r: 2.4 });
    addBox(fr, 'stone', 0, -0.22, 0, w + 0.56, 0.7, d + 0.56, NC);
    addBox(fr, 'woodFloor', 0, 0.1, 0, w - 0.1, 0.2, d - 0.1);
    const door = { a: -dw, b: dw, y0: H0, y1: dh }, wb = { a: -0.7, b: 0.7, y0: 1.15, y1: 2.15 }, wl = { a: -0.65, b: 0.65, y0: 1.15, y1: 2.15 };
    wallXOpen(fr, wall, -hw, hw, -hd, WB, H1, t, door); wallXOpen(fr, wall, -hw, hw, hd, WB, H1, t, wb);
    wallZOpen(fr, wall, -hw, -hd, hd, WB, H1, t, wl); wallZ(fr, wall, hw, -hd, hd, WB, H1, t);
    trimDoor(fr, 'x', -hd, door, -1, t); trimWin(fr, 'x', hd, wb, 1, t, true); trimWin(fr, 'z', -hw, wl, -1, t, true);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(fr, WD, sx * hw, (WB + H1 + 0.03) / 2, sz * hd, 0.3, H1 + 0.03 - WB, 0.3, NC);
    // wall plate all round, then battens from the footing up to it: evenly spaced, none across an opening, a shutter or a door leaf
    const sides = [['x', -hd, -1, hw, [[0, dw + 2.05]]], ['x', hd, 1, hw, [[0, 1.45]]], ['z', -hw, -1, hd, [[0, 1.4]]], ['z', hw, 1, hd, []]];
    for (const [ax, at, out, half, keep] of sides) {
      const n0 = at + out * (f + 0.02), len = half * 2 + 0.3;
      if (ax === 'x') addBox(fr, WD, 0, H1 + 0.02, n0, len, 0.14, 0.06, NC); else addBox(fr, WD, n0, H1 + 0.02, 0, 0.06, 0.14, len, NC);
      const n = Math.round((half * 2 - 0.6) / 1.1), nb = at + out * (f + 0.0125);
      for (let i = 1; i < n; i++) {
        const u = -half + 0.3 + ((half * 2 - 0.6) * i) / n;
        if (keep.some(([c, r]) => Math.abs(u - c) < r)) continue;
        if (ax === 'x') addBox(fr, WD, u, (0.13 + H1 - 0.05) / 2, nb, 0.08, H1 - 0.18, 0.045, NC); else addBox(fr, WD, nb, (0.13 + H1 - 0.05) / 2, u, 0.045, H1 - 0.18, 0.08, NC);
      }
    }
    // sliding doors: a rail over the doorway, each leaf hung from it by two straps and standing open beside the frame
    const zr = -hd - f;                                               // outer face of the front wall
    addBox(fr, 'metalDark', 0, dh + 0.3, zr - 0.115, 4 * dw + 0.9, 0.05, 0.05, NC);
    for (const sx of [-1, 1]) {
      const lw = dw + 0.06, cxl = sx * (dw + 0.2 + lw / 2), y0l = H0 + 0.05, y1l = dh + 0.14, zl = zr - 0.115;
      addBox(fr, 'planks', cxl, (y0l + y1l) / 2, zl, lw, y1l - y0l, 0.05, NC);
      for (const y of [y0l + 0.12, (y0l + y1l) / 2, y1l - 0.12]) addBox(fr, WD, cxl, y, zl - 0.04, lw - 0.04, 0.14, 0.03, NC);                  // ledges
      for (const e of [-1, 1]) {
        addBox(fr, WD, cxl + e * (lw / 2 - 0.07), (y0l + y1l) / 2, zl - 0.04, 0.1, y1l - y0l - 0.04, 0.03, NC);                                  // stiles
        addBox(fr, 'metalDark', cxl + e * (lw / 2 - 0.3), dh + 0.2, zl - 0.055, 0.05, 0.26, 0.06, NC);                                          // hanger straps
      }
    }
    gableRoof(fr, yaw, y0, 'shingle', wall, w, d, H1, rise, t, 0.5, KIND.WOOD);
    for (const sx of [-1, 1]) { addBox(fr, WD, sx * (hw + f + 0.015), H1 + 0.95, 0, 0.05, 0.9, 0.8, NC); addBox(fr, 'planks', sx * (hw + f + 0.02), H1 + 1.46, 0, 0.08, 0.1, 1.0, NC); }   // loft vents
    // clutter
    const c1 = { x: fr.x(hw + 1.3, -hd + 1), z: fr.z(hw + 1.3, -hd + 1) }, c2 = { x: fr.x(-hw + 1.1, hd - 1.1), z: fr.z(-hw + 1.1, hd - 1.1) };
    addCrate(c1.x, c1.z, yaw + 0.3);
    props.crate.push({ x: c2.x, y: y0 + 0.2, z: c2.z, yaw: yaw + 0.1, s: 1 });
    pushBoxCollider(c2.x, y0 + 0.65, c2.z, 0.9, 0.9, 0.9, yaw + 0.1, KIND.WOOD);
    if (rnd() < 0.7) addBarrel(fr.x(-hw - 0.8, -hd + 0.6), fr.z(-hw - 0.8, -hd + 0.6));
  }
  // timber cottage: a village house in planks under a shingle roof, with a crate and a water butt outside
  function addCottage(cx, cz, yaw, w, d) {
    const fr = addHouse(cx, cz, yaw, w, d, { wall: 'planks', roof: 'shingle', kind: 'cabin', pad: 1.5 }), hw = w / 2, hd = d / 2;
    addCrate(fr.x(hw + 1.3, -hd + 1), fr.z(hw + 1.3, -hd + 1), yaw + 0.3);
    if (rnd() < 0.7) addBarrel(fr.x(-hw - 0.8, -hd + 0.6), fr.z(-hw - 0.8, -hd + 0.6));
  }

  // Names the map-specific sections below fill in and the shared tail (queries, routes, the returned world) reads.
  let paved = [], mills = [], craters = [], trees = [], rocks = [], nearSite = () => false;
  const kit = { seed, rnd, H, carve, berm, mud, ug, idx, forCells, heightAt, YV, NC, KIND, pieces, colliders, sandbags, props, buildings, fires, sites, roads, lamps, under, doors, windows, trees,
    mkFrame, pushBoxCollider, addBox, wallX, wallZ, wallXOpen, wallZOpen, wallMulti, slab, steps, fitting, trimWin, trimDoor, band, lampAt, lampPost, addCrate, addBarrel, addSandbagRow, carveRect, gableRoof };
  const bund = VILLAGE ? null : bundSetup(kit);          // lays the ground first: the camps below read heights
  // ---------------------------------------------------------------- the two camps at either end of the village
  // (local frame: lx = right, lz = -forward; forward points at the enemy)
  // The camps draw their random numbers from a stream of their own, and the main stream is then moved on by exactly what the
  // camps used to take from it (CAMP_RND numbers): redrawing a camp never reshuffles the village, woods and fields laid out after it.
  const bases = [], CAMP_RND = 740;
  if (VILLAGE) rndNow = mulberry32(seed + 9173);          // (the Bund lays its camps out from the main stream: its layout was fixed that way)
  for (const team of [0, 1]) {
    const bx = team === 0 ? -BASE_X : BASE_X, yaw = team === 0 ? -Math.PI / 2 : Math.PI / 2;
    // On the Bund the camp is squeezed between the bank fronts and the quay: same layout, narrower, centred on the roadway.
    const CZ = bund ? bund.campZ : 0, RS = bund ? bund.campS : 1, fr0 = mkFrame(bx, CZ, yaw, YV);
    const fr = RS === 1 ? fr0 : { x: (lx, lz) => fr0.x(lx * RS, lz), z: (lx, lz) => fr0.z(lx * RS, lz), yaw, y0: YV };
    const P = (r, f) => ({ x: fr.x(r, -f), z: fr.z(r, -f) });
    sites.push({ x: bx, z: CZ, r: 37 });
    if (VILLAGE) forCells(bx - 42, -42, bx + 42, 42, (x, z, i) => { mud[i] = Math.max(mud[i], 0.6 * (1 - smoothstep(27, 39, Math.hypot(x - bx, z)))); });
    // command post
    addBox(fr, 'concrete', 0, 1.8, 20, 10, 3.6, 6);
    for (const a of [-1, 1]) {
      addBox(fr, 'concrete', 0, 3.85, 20 + a * 2.85, 10, 0.5, 0.3); addBox(fr, 'concrete', a * 4.85, 3.85, 20, 0.3, 0.5, 6);
      addBox(fr, 'glass', a * 2.9, 2.2, 16.97, 1.8, 0.9, 0.08, NC);
    }
    addBox(fr, 'metalDark', 0, 1.1, 16.97, 1.4, 2.2, 0.08, NC);
    pieces.push({ k: 'pole', m: 'metalDark', x: fr.x(3, 21), y: YV + 3.6, z: fr.z(3, 21), r: 0.06, h: 6 });
    // barracks huts — NPC reinforcements walk out of these; nothing can destroy them
    const npcSpawns = [];
    for (const r of [-17, 17]) {
      pieces.push({ k: 'quonset', m: 'metal', x: fr.x(r, 8), y: YV, z: fr.z(r, 8), len: 14, r: 4.6, yaw });
      pushBoxCollider(fr.x(r, 8), YV + 1.6, fr.z(r, 8), 8.6, 3.2, 14, yaw, KIND.METAL);
      pushBoxCollider(fr.x(r, 8), YV + 3.8, fr.z(r, 8), 5.4, 1.4, 14, yaw, KIND.METAL);
      addBox(fr, 'metalDark', r, 1.25, 0.96, 2.4, 2.5, 0.1, NC);
      addBox(fr, 'lampN', r, 2.75, 0.9, 0.5, 0.14, 0.2, NC); lamps.push({ x: fr.x(r, -0.6), y: YV + 2.4, z: fr.z(r, -0.6), i: 1.2 });
      for (const j of [-2.4, 0, 2.4]) npcSpawns.push(P(r + j, 1.2), P(r + j, 3.6));
    }
    for (const r of [-29, 29]) {
      const p = P(r, -9);
      pieces.push({ k: 'tent', m: 'canvas', x: p.x, y: YV, z: p.z, w: 4.4, len: 5.6, h: 2.5, yaw });
      pushBoxCollider(p.x, YV + 1.0, p.z, 3.6, 2.0, 5.4, yaw, KIND.SAND);
    }
    const flag = P(0, -13);
    pieces.push({ k: 'pole', m: 'metalDark', x: flag.x, y: YV, z: flag.z, r: 0.07, h: 11 });
    colliders.push({ t: 1, x: flag.x, z: flag.z, r: 0.12, y0: YV - 0.2, y1: YV + 11, k: KIND.METAL });
    for (const [r, f] of [[-9, -14.5], [-8, -15.3], [-9.1, -16.2], [9.5, -15], [10.4, -15.6], [-27, 0], [27, -1], [27.9, 0]]) { const p = P(r, f); addCrate(p.x, p.z, rnd() * 3); }
    for (const [r, f] of [[-7.6, -14.2], [11.4, -14.4], [26, 1.2], [-28.2, -1]]) { const p = P(r, f); addBarrel(p.x, p.z); }
    const row = (r0, f0, r1, f1, l = 3) => { const a = P(r0, f0), b = P(r1, f1); addSandbagRow(a.x, a.z, b.x, b.z, l); };

    let tankPads, depot;
    if (VILLAGE) {
      // ---- supply depot (补给站): the camp's two tanks stand in the left half of the forecourt, beside the gate. Their hard
      // standings are toed in toward the village, so each tank looks straight down its own track at the start of the main street,
      // and nothing stands between a bay and the road: no sandbags, no tower, no gun. A blast wall closes the depot off from the
      // camp behind it and sandbags cover its outer flank; the front, and the side toward the gate, are open.
      const DA = DEPOT.angle, du = [Math.sin(DA), Math.cos(DA)], dv = [Math.cos(DA), -Math.sin(DA)], dyaw = yaw - DA;
      const D = (c, a = 0, b = 0) => P(c[0] + du[0] * a + dv[0] * b, c[1] + du[1] * a + dv[1] * b);   // a metres ahead of / b metres to the right of bay centre c
      const C1 = DEPOT.bay, C2 = [C1[0] - dv[0] * DEPOT.gap, C1[1] - dv[1] * DEPOT.gap];             // inner bay (by the gate), outer bay
      const tracks = []; tankPads = [C1, C2].map((c) => ({ ...D(c), yaw: dyaw })); depot = { yaw: dyaw, w: 4.7, l: 9.2, tracks };
      for (const c of [C1, C2]) {
        const p = D(c), fb = mkFrame(p.x, p.z, dyaw, YV);
        addBox(fb, 'concrete', 0, 0, 0, 4.7, 0.12, 9.2);                                               // hard standing, edged in yellow
        for (const s of [-1, 1]) addBox(fb, 'paintY', s * 2.2, 0.06, 0, 0.14, 0.05, 9.06, NC);
        addBox(fb, 'paintY', 0, 0.06, 4.46, 4.26, 0.05, 0.14, NC);
        props.net.push({ x: p.x, y: YV, z: p.z, yaw: dyaw, w: 6.6, l: 10.5, h: 4.3 });
        // the track out: straight ahead to the main street, or to the ring road if that comes first
        let L = 6;
        const off = (l) => { const q = D(c, l); return q.z - roadZ(q.x); }, s0 = Math.sign(off(L));
        while (Math.sign(off(L)) === s0 && Math.abs(D(c, L + 0.25).x) > 68.5) L += 0.25;
        const q = D(c, L); tracks.push([[p.x, p.z], [q.x, q.z]]);
      }
      forCells(bx - 42, -42, bx + 42, 42, (x, z, i) => {           // churned, oily ground on the tracks and round the bays
        let d = 1e9;
        for (const [a, b] of tracks) d = Math.min(d, distSeg(x, z, a[0], a[1], b[0], b[1]));
        mud[i] = Math.max(mud[i], 1 - smoothstep(2.3, 4.0, d));
      });
      {
        // blast wall behind both bays, with the depot's name board on it
        const wl = DEPOT.gap + 7.0, mid = D(C1, -5.4, 3.5 - wl / 2), fw = mkFrame(mid.x, mid.z, dyaw, YV), n = 5;
        for (let i = 0; i < n; i++) { const lx = -wl / 2 + (wl * (i + 0.5)) / n; addBox(fw, 'concrete', lx, 0.85, 0, wl / n - 0.07, 1.9, 0.4); addBox(fw, 'concrete', lx, 0.02, 0, wl / n - 0.07, 0.3, 0.95, NC); }
        const sb = D(C1, -5.4, 0.2); props.depot.push({ x: sb.x, y: YV, z: sb.z, yaw: dyaw, team });
        // sandbags from the camp's corner to the wall, and forward along the outer bay
        const k0 = D(C2, -5.4, -3.7), k1 = D(C2, 3.2, -3.7), c0 = P(-30.5, 15);
        addSandbagRow(c0.x, c0.z, k0.x, k0.z, 3); addSandbagRow(k0.x, k0.z, k1.x, k1.z, 3);
        // fuel, ammunition, spares along the wall; a lamp between the bays
        for (const [a, b] of [[-4.1, -2.6], [-4.1, -4.0], [-3.45, -3.3]]) { const o = D(C1, a, b); addBarrel(o.x, o.z); }
        { const o = D(C1, -4.75, -3.3); lampPost(o.x, o.z, yaw + Math.PI / 2 - DA); }
        for (const [c, a, b, cnt] of [[C1, -4.6, 2.3, 3], [C2, -4.6, 1.2, 2], [C2, -4.55, -0.6, 3]]) { const o = D(c, a, b); props.ammo.push({ x: o.x, y: YV, z: o.z, yaw: dyaw + a, n: cnt }); }
        for (const [a, b] of [[-4.4, -2.7], [-3.5, -2.95]]) { const o = D(C2, a, b); addCrate(o.x, o.z, dyaw + rnd() * 0.5, 0.95); }
        { const o = D(C1, -4.5, 3.0); props.tire.push({ x: o.x, y: YV, z: o.z, yaw: 1, n: 3 }); }
      }

      // perimeter: sandbags with the gate toward the village (its left side is the depot), two watch towers
      row(6, 22, 25, 21); row(-32, -4, -31, 13); row(31, 13, 32, -4); row(26.5, 20, 30.5, 15);
      { const p = P(23.5, 15.5); addTower(p.x, p.z, yaw); } { const p = P(-27.4, 10.6); addTower(p.x, p.z, yaw); }
    } else {
      // The Bund keeps the camp it was laid out around: sandbags on both sides of the gate, the tanks under nets on either flank,
      // no watch towers (nothing there is tall enough to hide the other camp from them).
      row(-25, 21, -6, 22); row(6, 22, 25, 21); row(-32, -4, -31, 13); row(31, 13, 32, -4); row(-30.5, 15, -26.5, 20); row(26.5, 20, 30.5, 15);
      tankPads = [[-25.5, 6], [25.5, 6]].map(([r, f]) => ({ ...P(r, f), yaw }));
    }
    const playerSpawns = [];
    for (let r = -8; r <= 8; r += 4) for (let f = -12; f <= -3; f += 3) playerSpawns.push(P(r, f));
    for (const r of [-12, 12]) {
      const p = P(r, -22), ty = yaw + (r > 0 ? 0.08 : -0.06);
      props.truck.push({ x: p.x, y: YV, z: p.z, yaw: ty, team });
      pushBoxCollider(p.x, YV + 1.35, p.z, 2.5, 2.7, 6.6, ty, KIND.METAL);
      const q = P(r * 1.28, -19); props.tire.push({ x: q.x, y: YV, z: q.z, yaw: r, n: 3 });
    }
    for (const [r, f] of VILLAGE ? [[-22.6, 7.2], [14.5, 16.5]] : [[-14.5, 16.5], [14.5, 16.5]]) {          // field guns: one behind the depot wall, one right of the gate (the Bund: either side of the gate)
      const p = P(r, f);
      props.howitzer.push({ x: p.x, y: YV, z: p.z, yaw: yaw + (r > 0 ? -0.12 : 0.12), team });
      colliders.push({ t: 1, x: p.x, z: p.z, r: 1.35, y0: YV - 0.2, y1: YV + 1.7, k: KIND.METAL });
      for (const [dr, df, n] of [[2.5, -1.3, 3], [-2.4, -1.7, 2]]) { const a = P(r + dr, f + df); props.ammo.push({ x: a.x, y: YV, z: a.z, yaw: yaw + dr, n }); }
    }
    if (!VILLAGE) for (const pad of tankPads) props.net.push({ x: pad.x, y: YV, z: pad.z, yaw, w: 7.4, l: 10.5, h: 4.3 });
    for (const [r, f, n] of [[-29, 4, 3], [29.5, 9, 2], [-21, -17, 2]]) { const a = P(r, f); props.ammo.push({ x: a.x, y: YV, z: a.z, yaw: yaw + r, n }); }
    { const m = P(-7.5, -26); props.mast.push({ x: m.x, y: YV, z: m.z, h: 19 }); colliders.push({ t: 1, x: m.x, z: m.z, r: 0.35, y0: YV - 0.2, y1: YV + 19, k: KIND.METAL }); }
    { const g = P(5.2, 25.5); props.sign.push({ x: g.x, y: heightAt(g.x, g.z), z: g.z, yaw: yaw + Math.PI, team }); }
    for (const r of VILLAGE ? [7.5] : [-7.5, 7.5]) { const g = P(r, 23.6); lampPost(g.x, g.z, yaw + (r > 0 ? Math.PI / 2 : -Math.PI / 2)); }
    bases.push({ team, x: bx, z: CZ, yaw, ring: [27, 13], flag: { x: flag.x, y: YV + 11, z: flag.z }, npcSpawns, playerSpawns, tankPads, ...(depot ? { depot } : null) });
  }
  if (VILLAGE) { rndNow = rndMain; for (let i = 0; i < CAMP_RND; i++) rndMain(); }

  if (bund) bund.build(bases);
  if (VILLAGE) {
  // ---------------------------------------------------------------- the village
  // Everything inside the ring road stands on one level shelf (YV), so the paved square can roof the tunnel that links the
  // church crypt with the inn cellar. f0 is the world-aligned frame at shelf level.
  const f0 = mkFrame(0, 0, 0, YV), BD = 3.0, ST = 'stone', CB = 'cobble';
  under.y = YV - 0.2;
  const PLAZA = 17;                       // radius of the round market place
  paved = [[-PLAZA, -PLAZA, PLAZA, PLAZA], [-14, -26.5, -4, -11.5], [-17, 11.5, -5, 18.5]];
  pieces.push({ k: 'cyl', m: CB, x: 0, y: YV - 0.28, z: 0, r: PLAZA, r2: PLAZA, h: 0.38, seg: 56 }); colliders.push({ t: 1, x: 0, z: 0, r: PLAZA, y0: YV - 0.28, y1: YV + 0.1, k: KIND.STONE });
  for (const [x0, z0, x1, z1] of [[-14, -24.25, -4, -11.5], [-11.95, -26.5, -4, -24.25], [-17, 11.5, -5, 18.5]]) slab(f0, CB, x0, x1, z0, z1, 0.1, 0.38);
  for (const [x0, z0, x1, z1] of paved) {
    forCells(x0 - 2, z0 - 2, x1 + 2, z1 + 2, (x, z, i) => { mud[i] = Math.max(mud[i], x >= x0 - 1 && x <= x1 + 1 && z >= z0 - 1 && z <= z1 + 1 ? 1 : 0.6); });
  }
  sites.push({ x: 0, z: 0, r: 19 }, { x: -9, z: -20, r: 8 }, { x: -11, z: 16, r: 7 });

  // --- the monument: a stepped base and a drum tall enough to hide one street mouth from the other, a bronze soldier on top
  {
    const y = YV + 0.1, fm = mkFrame(0, 0, 0.5, y), BZ = 'bronze';
    for (const [r, h0, h] of [[6.6, 0, 0.4], [5.8, 0.4, 0.4]]) { pieces.push({ k: 'cyl', m: ST, x: 0, y: y + h0, z: 0, r, r2: r, h, seg: 40 }); colliders.push({ t: 1, x: 0, z: 0, r, y0: y + h0 - 0.3, y1: y + h0 + h, k: KIND.STONE }); }
    pieces.push({ k: 'cyl', m: ST, x: 0, y: y + 0.8, z: 0, r: 5.0, r2: 5.0, h: 2.5, seg: 40 }, { k: 'cyl', m: ST, x: 0, y: y + 3.3, z: 0, r: 5.25, r2: 5.25, h: 0.22, seg: 40 }, { k: 'cyl', m: BZ, x: 0, y: y + 2.2, z: 0, r: 5.04, r2: 5.04, h: 0.5, seg: 40 });
    colliders.push({ t: 1, x: 0, z: 0, r: 5.0, y0: y + 0.5, y1: y + 3.52, k: KIND.STONE });
    addBox(fm, ST, 0, 3.52 + 1.3, 0, 2.6, 2.6, 2.6); addBox(fm, ST, 0, 3.52 + 2.7, 0, 3.0, 0.24, 3.0, NC); addBox(fm, BZ, 0, 3.52 + 1.3, 1.32, 1.6, 1.2, 0.06, NC);
    const B = 3.52 + 2.82;   // the figure: striding, rifle raised in the right hand, standard in the left
    addBox(fm, BZ, -0.34, B + 1.1, 0.25, 0.5, 2.2, 0.6, { tilt: -0.22, collide: false }); addBox(fm, BZ, 0.34, B + 1.1, -0.2, 0.5, 2.2, 0.6, { tilt: 0.2, collide: false });
    addBox(fm, BZ, 0, B + 3.05, 0.05, 1.5, 1.9, 0.85, NC); addBox(fm, BZ, 0, B + 2.1, 0.02, 1.25, 0.5, 0.8, NC); addBox(fm, BZ, 0, B + 2.9, -0.5, 1.7, 2.6, 0.12, { tilt: 0.16, collide: false });
    pieces.push({ k: 'cyl', m: BZ, x: 0, y: y + B + 4.0, z: 0, r: 0.36, r2: 0.4, h: 0.85 }, { k: 'cyl', m: BZ, x: 0, y: y + B + 4.75, z: 0, r: 0.5, r2: 0.3, h: 0.3 });
    addBox(fm, BZ, 1.0, B + 4.3, 0.1, 0.4, 1.9, 0.42, { rot: 0, tilt: 0.25, collide: false }); addBox(fm, BZ, 1.12, B + 5.6, 0.45, 0.13, 2.4, 0.13, { tilt: 0.25, collide: false });
    addBox(fm, BZ, -0.98, B + 3.0, 0.3, 0.4, 1.8, 0.42, { tilt: -0.5, collide: false }); pieces.push({ k: 'pole', m: BZ, x: fm.x(-1.25, 0.9), y: y + B, z: fm.z(-1.25, 0.9), r: 0.06, h: 7.2 });
    addBox(fm, BZ, -1.25, B + 6.3, 1.9, 0.05, 1.5, 2.0, NC);
    pushBoxCollider(0, y + B + 2.4, 0, 2.0, 4.8, 1.6, 0.5, KIND.METAL);
    for (const a of [0.5, 2.07, 3.64, 5.21]) lamps.push({ x: Math.sin(a) * 7.2, y: y + 1.2, z: Math.cos(a) * 7.2, i: 1.1 });
  }
  // --- market stalls and benches round the edge of the plaza
  const stall = (x, z, yaw) => {
    const fr = mkFrame(x, z, yaw, YV + 0.1);
    for (const sx of [-1.35, 1.35]) for (const sz of [-0.95, 0.95]) addBox(fr, 'woodDark', sx, 1.15, sz, 0.09, 2.3, 0.09, NC);
    addBox(fr, 'awning', 0, 2.44, 0, 3.1, 0.06, 2.4, { tilt: 0.17, collide: false });
    addBox(fr, 'planks', 0, 0.45, -0.6, 2.6, 0.9, 0.8);
    addBox(fr, 'planksDark', 0.7, 1.05, -0.6, 0.7, 0.3, 0.5, NC); addBox(fr, 'planksDark', -0.6, 1.0, -0.55, 0.5, 0.2, 0.5, NC);
  };
  stall(10.6, -10.8, -0.78); stall(-10.6, 10.8, 2.36); stall(11, 10.4, 0.8 + Math.PI); stall(-10.9, -10.3, 0.82);
  for (const [x, z, yaw] of [[-14.6, 5.6, 1.2], [14.6, -5.6, 1.2], [5.6, 14.6, 0.37], [-5.6, -14.8, 0.37]]) { const fr = mkFrame(x, z, yaw, YV + 0.1); addBox(fr, 'planks', 0, 0.42, 0, 1.8, 0.1, 0.45); addBox(fr, ST, -0.7, 0.2, 0, 0.16, 0.4, 0.4); addBox(fr, ST, 0.7, 0.2, 0, 0.16, 0.4, 0.4); }

  // --- church: nave, a bell tower that can be climbed to the belfry, and a crypt underneath
  {
    const PL = 'plasterC', HN = 7.0, t = 0.5, fn = mkFrame(-22.6, -29.5, 0, YV), ft = mkFrame(-9.2, -29.5, 0, YV);
    sites.push({ x: -22, z: -29.5, r: 14.5 });
    buildings.push({ kind: 'church', x: -22.6, z: -29.5, yaw: 0, w: 20.8, d: 10, y0: YV }, { kind: 'tower', x: -9.2, z: -29.5, yaw: 0, w: 6, d: 6, y0: YV });
    // crypt
    carveRect(-20, -33, -7, -27, BD); under.rects.push([-20.5, -33.5, -6.5, -26.5]);
    wallX(f0, ST, -20.5, -6.5, -33.25, -BD, -0.28, 0.5);
    wallXOpen(f0, ST, -20.5, -6.5, -26.75, -BD, -0.28, 0.5, { a: -11, b: -8, y0: -BD, y1: -BD + 2.3 });
    wallZ(f0, ST, -20.25, -33, -27, -BD, -0.28, 0.5); wallZ(f0, ST, -6.75, -33, -27, -BD, -0.28, 0.5);
    steps(f0, ST, 'x', -19.4, 1, -33, -31.8, -BD, BD + 0.1, 13);
    for (const [x, z] of [[-17.6, -28.1], [-13.6, -28.1], [-9.6, -32.2]]) { addBox(f0, ST, x, -BD + 0.45, z, 2.1, 0.9, 0.9); addBox(f0, ST, x, -BD + 0.96, z, 2.3, 0.12, 1.06, NC); }
    for (const x of [-15.6, -11.8]) addBox(f0, ST, x, -BD / 2 - 0.14, -30.2, 0.5, BD - 0.28, 0.5);
    for (const [x, z] of [[-16.5, -29.8], [-10, -29.5]]) { addBox(f0, 'lamp', x, -0.42, z, 0.5, 0.12, 0.18, NC); under.lamps.push([x, YV - 0.5, z]); }
    // nave floor (stairwell left open), walls with tall windows, buttresses
    slab(f0, ST, -33, -12.2, -34.5, -33, 0.1, 0.38); slab(f0, ST, -33, -19.4, -33, -31.8, 0.1, 0.38); slab(f0, ST, -14.46, -12.2, -33, -31.8, 0.1, 0.38); slab(f0, ST, -33, -12.2, -31.8, -24.5, 0.1, 0.38);
    addBox(f0, 'woodDark', -17.2, 0.55, -31.74, 4.4, 0.9, 0.08); addBox(f0, 'woodDark', -19.44, 0.55, -32.4, 0.08, 0.9, 1.2);
    const W = (c) => ({ a: c - 0.6, b: c + 0.6, y0: 1.3, y1: 4.6 });
    const nN = [W(-30), W(-25.5), W(-21), W(-16.5)], nS = [W(-30), W(-25.5), { a: -21.75, b: -20.25, y0: 0.1, y1: 2.5, door: 1 }, W(-16.5)];
    const nW = [{ a: -30.1, b: -28.9, y0: 4.0, y1: 5.3 }, { a: -26.95, b: -25.65, y0: 0.1, y1: 2.3, door: 1 }];
    // (the walls start below ground so nothing shows under them, and the long ones run on to the outer corners)
    const WBN = -0.3;
    wallMulti(f0, PL, 'x', -33 - t / 2, -12.2 + t / 2, -34.5, WBN, HN, t, nN); wallMulti(f0, PL, 'x', -33 - t / 2, -12.2 + t / 2, -24.5, WBN, HN, t, nS); wallMulti(f0, PL, 'z', -34.5, -24.5, -33, WBN, HN, t, nW);
    wallZ(f0, PL, -12.2, -34.5, -32.5, WBN, HN, t); wallZ(f0, PL, -12.2, -26.5, -24.5, WBN, HN, t);
    for (const o of nN) trimWin(f0, 'x', -34.5, o, -1, t, false);
    for (const o of nS) if (o.door) trimDoor(f0, 'x', -24.5, o, 1, t); else trimWin(f0, 'x', -24.5, o, 1, t, false);
    trimWin(f0, 'z', -33, nW[0], -1, t, false); trimDoor(f0, 'z', -33, nW[1], -1, t);
    for (const x of [-27.75, -23.25, -18.75, -14.2]) for (const s of [-1, 1]) { addBox(f0, ST, x, 2.5, -29.5 + s * 5.6, 0.7, 5.0, 0.8); addBox(f0, ST, x, 5.25, -29.5 + s * 5.45, 0.7, 0.5, 0.5, NC); }
    gableRoof(fn, 0, YV, 'slate', PL, 20.8, 10, HN, 4.2, t, 0.45);
    // interior: altar, pews either side of the aisle, font, chandeliers
    addBox(f0, ST, -31.3, 0.25, -29.5, 2.8, 0.3, 5.2); addBox(f0, ST, -31.6, 0.9, -29.5, 0.9, 1.0, 2.2); addBox(f0, 'woodDark', -32.6, 2.9, -29.5, 0.12, 2.6, 0.12, NC); addBox(f0, 'woodDark', -32.6, 3.5, -29.5, 0.12, 0.12, 1.3, NC);
    for (const x of [-28.4, -26.6, -24.8, -23]) for (const z of [-31.9, -27.1]) { addBox(f0, 'woodDark', x, 0.575, z, 0.5, 0.95, 3.0); addBox(f0, 'planks', x + 0.32, 0.5, z, 0.4, 0.08, 2.94, NC); }
    pieces.push({ k: 'cyl', m: ST, x: -15.5, y: YV + 0.1, z: -26.9, r: 0.3, r2: 0.55, h: 1.0 }); colliders.push({ t: 1, x: -15.5, z: -26.9, r: 0.5, y0: YV, y1: YV + 1.1, k: KIND.STONE });
    lampAt(f0, -26, 5.6, -29.5, 1.7); lampAt(f0, -17.5, 5.6, -29.5, 1.7);
    // tower shell in three bands: doors, shaft with arrow slits, belfry with open arches
    slab(ft, ST, -3, 3, -3, 3, 0.1, 0.38);
    wallXOpen(ft, ST, -3, 3, 2.75, 0.1, 4.2, t, { a: -0.8, b: 0.8, y0: 0.1, y1: 2.6 }); wallX(ft, ST, -3, 3, -2.75, 0.1, 4.2, t);
    wallZOpen(ft, ST, 2.75, -3, 3, 0.1, 4.2, t, { a: -0.7, b: 0.7, y0: 0.1, y1: 2.4 }); wallZOpen(ft, ST, -2.75, -3, 3, 0.1, 4.2, t, { a: -1.5, b: 1.5, y0: 0.1, y1: 4.0 });
    trimDoor(ft, 'x', 2.75, { a: -0.8, b: 0.8, y0: 0.1, y1: 2.6 }, 1, t); trimDoor(ft, 'z', 2.75, { a: -0.7, b: 0.7, y0: 0.1, y1: 2.4 }, 1, t);
    wallXOpen(ft, ST, -3, 3, 2.75, 4.2, 12.1, t, { a: 1.5, b: 2.2, y0: 5.1, y1: 6.3 }); wallX(ft, ST, -3, 3, -2.75, 4.2, 12.1, t);
    wallZOpen(ft, ST, 2.75, -3, 3, 4.2, 12.1, t, { a: 1.5, b: 2.2, y0: 5.1, y1: 6.3 }); wallZ(ft, ST, -2.75, -3, 3, 4.2, 12.1, t);
    const arch = { a: -1.9, b: 1.9, y0: 13.0, y1: 15.0 };
    wallXOpen(ft, ST, -3, 3, 2.75, 12.1, 15.5, t, arch); wallXOpen(ft, ST, -3, 3, -2.75, 12.1, 15.5, t, arch); wallZOpen(ft, ST, 2.75, -3, 3, 12.1, 15.5, t, arch); wallZOpen(ft, ST, -2.75, -3, 3, 12.1, 15.5, t, arch);
    for (const y of [4.2, 12.1, 15.5]) band(ft, ST, 3, 3, y, 0.22);                                     // string courses round the outside
    addBox(ft, ST, 0, 15.62, 0, 6.5, 0.24, 6.5);
    pieces.push({ k: 'pyr', m: 'slate', x: -9.2, y: YV + 15.74, z: -29.5, w: 6.3, h: 6.4, yaw: 0 }); pushBoxCollider(-9.2, YV + 17.2, -29.5, 3.2, 3, 3.2, 0, KIND.STONE);
    addBox(ft, 'metalDark', 0, 22.8, 0, 0.08, 1.5, 0.08, NC); addBox(ft, 'metalDark', 0, 23.1, 0, 0.62, 0.08, 0.08, NC);
    pieces.push({ k: 'cyl', m: 'metalDark', x: -9.2, y: YV + 13.7, z: -29.5, r: 0.62, r2: 0.3, h: 0.9 }); addBox(ft, 'woodDark', 0, 14.8, 0, 5.2, 0.2, 0.2, NC);
    // spiral of floating flights round the inside of the shaft: six flights, 2 m each
    const TR = 'planks', fl = (k, ax, u0, dir, v0, v1) => steps(ft, TR, ax, u0, dir, v0, v1, 0.1 + 2 * k, 1.75, 7, 0.4, false);
    fl(0, 'x', -1.4, 1, -2.5, -1.4); slab(ft, TR, 1.4, 2.5, -2.5, -1.4, 2.1, 0.2);
    fl(1, 'z', -1.4, 1, 1.4, 2.5); slab(ft, TR, 1.4, 2.5, 1.4, 2.5, 4.1, 0.2);
    fl(2, 'x', 1.4, -1, 1.4, 2.5); slab(ft, TR, -2.5, -1.4, 1.4, 2.5, 6.1, 0.2);
    fl(3, 'z', 1.4, -1, -2.5, -1.4); slab(ft, TR, -2.5, -1.4, -2.5, -1.4, 8.1, 0.2);
    fl(4, 'x', -1.4, 1, -2.5, -1.4); slab(ft, TR, 1.4, 2.5, -2.5, -1.4, 10.1, 0.2);
    fl(5, 'z', -1.4, 1, 1.4, 2.5);
    slab(ft, 'woodFloor', -2.5, 1.4, -2.5, 2.5, 12.1, 0.22); slab(ft, 'woodFloor', 1.4, 2.5, 1.4, 2.5, 12.1, 0.22);
    addBox(ft, 'woodDark', 1.36, 12.55, -0.55, 0.08, 0.9, 3.9);
    lampAt(ft, -0.8, 3.7, 0.6, 1.1); lamps.push({ x: -9.2, y: YV + 13.6, z: -29.5, i: 0.9 });
    addBox(ft, 'lampN', 1.4, 2.5, 3.08, 0.2, 0.3, 0.2, NC); lamps.push({ x: -7.8, y: YV + 2.2, z: -25.9, i: 1.3 });
    // graveyard west of the nave
    const gy = [-58, -37, -37, -21];
    sites.push({ x: -47.5, z: -29, r: 13.5 });
    stoneWall(gy[0], gy[1], gy[2], gy[1], 1.25); stoneWall(gy[0], gy[1], gy[0], gy[3], 1.25, 0.05); stoneWall(gy[0], gy[3], -49, gy[3], 1.25, 0); stoneWall(-46.6, gy[3], gy[2], gy[3], 1.25, 0);
    stoneWall(gy[2], gy[1], gy[2], -27.5, 1.25, 0); stoneWall(gy[2], -25.1, gy[2], gy[3], 1.25, 0);
    for (let x = -55.5; x <= -39.5; x += 3.2) for (let z = -35; z <= -23; z += 2.4) {
      if (rnd() < 0.26 || Math.hypot(x + 47.5, z + 29) < 2.4 || (x > -40.5 && Math.abs(z + 26.3) < 1.6)) continue;
      const h = 0.65 + rnd() * 0.45, fr = mkFrame(x + (rnd() - 0.5) * 0.5, z + (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.3 + Math.PI / 2, YV);
      if (rnd() < 0.3) { addBox(fr, ST, 0, 0.6, 0, 0.16, 1.4, 0.16); addBox(fr, ST, 0, 0.95, 0, 0.62, 0.15, 0.15, NC); } else addBox(fr, ST, 0, h / 2 - 0.05, 0, 0.64, h, 0.18);
    }
    addBox(f0, ST, -47.5, 0.4, -29, 1.7, 0.8, 1.7); addBox(f0, ST, -47.5, 1.9, -29, 0.32, 2.2, 0.32); addBox(f0, ST, -47.5, 2.4, -29, 1.2, 0.3, 0.3, NC);
  }

  // --- tunnel under the square: crypt (north) to inn cellar (south)
  carveRect(-11, -27, -8, 19, BD); under.rects.push([-11.4, -26.5, -7.6, 18.5]);
  wallZ(f0, ST, -11.2, -26.5, 18.5, -BD, -0.28, 0.4); wallZ(f0, ST, -7.8, -26.5, 18.5, -BD, -0.28, 0.4);
  for (let z = -22; z <= 15; z += 7.4) {
    for (const x of [-10.88, -8.12]) addBox(f0, 'woodDark', x, -BD / 2 - 0.14, z, 0.2, BD - 0.28, 0.2, NC);
    addBox(f0, 'woodDark', -9.5, -0.4, z, 3, 0.2, 0.2, NC);
    addBox(f0, 'lamp', -9.5, -0.56, z + 0.3, 0.4, 0.1, 0.16, NC); under.lamps.push([-9.5, YV - 0.7, z + 0.3]);
  }
  for (const [x, z, s] of [[-10.3, -6, 1], [-8.6, 6.5, 0.9], [-10.3, 7.2, 1.1]]) { props.crate.push({ x, y: YV - BD, z, yaw: x + z, s }); pushBoxCollider(x, YV - BD + 0.45 * s, z, 0.9 * s, 0.9 * s, 0.9 * s, x + z, KIND.WOOD); }

  // --- inn: two storeys, balcony over the square, cellar that opens into the tunnel
  {
    const fi = mkFrame(-11, 23, 0, YV), PL = 'plasterY', t = 0.3, F1 = 3.1, H2 = 5.9;
    sites.push({ x: -11, z: 23, r: 9.5 });
    buildings.push({ kind: 'inn', x: -11, z: 23, yaw: 0, w: 12, d: 9, y0: YV });
    carveRect(-16, 19, -6, 27, BD); under.rects.push([-16.5, 18.5, -5.5, 27.5]);
    wallXOpen(f0, ST, -16.5, -5.5, 18.75, -BD, -0.28, 0.5, { a: -11, b: -8, y0: -BD, y1: -BD + 2.3 });
    wallX(f0, ST, -16.5, -5.5, 27.25, -BD, -0.28, 0.5); wallZ(f0, ST, -16.25, 19, 27, -BD, -0.28, 0.5); wallZ(f0, ST, -5.75, 19, 27, -BD, -0.28, 0.5);
    steps(f0, ST, 'x', -16, 1, 25.8, 27, -BD, BD + 0.1, 13);
    for (const [x, z] of [[-7, 20.2], [-7.1, 21.4], [-6.9, 22.6], [-14.8, 19.9], [-13.6, 19.8]]) { props.barrel.push({ x, y: YV - BD, z, yaw: x * 3, s: 1.15 }); colliders.push({ t: 1, x, z, r: 0.4, y0: YV - BD - 0.2, y1: YV - BD + 1.05, k: KIND.WOOD }); }
    addBox(f0, 'planksDark', -6.6, -BD + 0.9, 25.6, 0.9, 1.8, 2.2); addBox(f0, 'planksDark', -12.5, -BD + 0.5, 23.2, 1, 1, 1); addBox(f0, 'planksDark', -13.6, -BD + 0.5, 23.6, 1, 1, 1, { rot: 0.5 });
    for (const [x, z] of [[-9.5, 21.5], [-13, 24.4]]) { addBox(f0, 'lamp', x, -0.42, z, 0.5, 0.12, 0.18, NC); under.lamps.push([x, YV - 0.5, z]); }
    // ground floor (the cellar stair is left open along the south wall)
    slab(f0, 'woodFloor', -17, -5, 18.5, 25.8, 0.1, 0.38); slab(f0, 'woodFloor', -11.06, -5, 25.8, 27, 0.1, 0.38); slab(f0, 'woodFloor', -17, -16, 25.8, 27, 0.1, 0.38); slab(f0, 'woodFloor', -17, -5, 27, 27.5, 0.1, 0.38);
    addBox(f0, 'woodDark', -13.75, 0.55, 25.76, 4.5, 0.9, 0.08);
    const D = (c, h = 0.65, top = 2.3) => ({ a: c - h, b: c + h, y0: 0.1, y1: top, door: 1 }), Wn = (c, y0 = 1.1, y1 = 2.25, h = 0.7) => ({ a: c - h, b: c + h, y0, y1 });
    const g = { n: [Wn(-3.6), D(0, 0.75), Wn(3.6)], s: [Wn(-3.2), D(3)], w: [D(-1), Wn(2.2, 1.1, 2.25, 0.55)], e: [Wn(3.2, 1.1, 2.25, 0.5)] };
    const u = { n: [Wn(-3.6, 4.1, 5.2), { a: -0.65, b: 0.65, y0: F1, y1: 5.2, door: 1 }, Wn(3.6, 4.1, 5.2)], s: [Wn(-3.6, 4.1, 5.2), Wn(0.2, 4.1, 5.2), Wn(3.8, 4.1, 5.2)], w: [Wn(-2, 4.1, 5.2, 0.6), Wn(2, 4.1, 5.2, 0.6)], e: [Wn(3.2, 4.1, 5.2, 0.5)] };
    for (const [o, ya, yb] of [[g, -0.3, F1], [u, F1, H2]]) {      // (ground-floor walls start below ground: nothing shows under them)
      wallMulti(fi, PL, 'x', -6, 6, -4.5, ya, yb, t, o.n); wallMulti(fi, PL, 'x', -6, 6, 4.5, ya, yb, t, o.s); wallMulti(fi, PL, 'z', -4.5, 4.5, -6, ya, yb, t, o.w); wallMulti(fi, PL, 'z', -4.5, 4.5, 6, ya, yb, t, o.e);
      for (const [ops, ax, at, out] of [[o.n, 'x', -4.5, -1], [o.s, 'x', 4.5, 1], [o.w, 'z', -6, -1], [o.e, 'z', 6, 1]]) for (const op of ops) if (op.door) trimDoor(fi, ax, at, op, out, t, o === g); else trimWin(fi, ax, at, op, out, t, true);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(fi, 'woodDark', sx * 6, (-0.25 + H2 + 0.03) / 2, sz * 4.5, 0.36, H2 + 0.28, 0.36, NC);
    for (const s of [-1, 1]) { addBox(fi, 'woodDark', 0, F1 - 0.05, s * 4.67, 12.4, 0.2, 0.06, NC); addBox(fi, 'woodDark', s * 6.17, F1 - 0.05, 0, 0.06, 0.2, 9.4, NC); }
    gableRoof(fi, 0, YV, 'tile', PL, 12, 9, H2, 2.6, t);
    addBox(fi, 'brick', -3.5, H2 + 2.9, 1.2, 0.8, 1.7, 0.8);
    // stair up along the east wall, upper floor, balcony
    steps(fi, 'planks', 'z', -2.8, 1, 4.55, 5.65, 0.1, 3.0, 12, 0.38, true);
    slab(fi, 'woodFloor', -6, 4.5, -4.5, 4.5, F1, 0.22); slab(fi, 'woodFloor', 4.5, 6, 1.8, 4.5, F1, 0.22); slab(fi, 'woodFloor', 4.5, 6, -4.5, -2.8, F1, 0.22);
    addBox(fi, 'woodDark', 4.46, F1 + 0.45, -0.5, 0.08, 0.9, 4.6); addBox(fi, 'woodDark', 5.1, F1 + 0.45, -2.84, 1.2, 0.9, 0.08);
    slab(fi, 'woodFloor', -3.3, 3.3, -5.95, -4.5, F1, 0.18);
    for (const sx of [-3.15, 3.15]) { addBox(fi, 'woodDark', sx, 1.51, -5.82, 0.16, 2.82, 0.16); addBox(fi, 'woodDark', sx * 1.02, F1 + 0.45, -5.25, 0.07, 0.9, 1.4); }
    addBox(fi, 'woodDark', 0, F1 + 0.45, -5.9, 6.5, 0.9, 0.07);
    addBox(fi, 'planksDark', 4.6, 2.55, -5.1, 1.0, 0.6, 0.06, NC); addBox(fi, 'metalDark', 4.6, 2.9, -4.85, 0.04, 0.04, 0.6, NC);
    // bar, tables, beds
    addBox(fi, 'planksDark', -3.4, 0.65, 0.7, 0.6, 1.1, 3.4); addBox(fi, 'planksDark', -5.4, 1.1, 0.9, 0.45, 2.0, 2.6);
    for (const [x, z] of [[1.4, -2.2], [2.2, 2.4], [-1, -2.6]]) addBox(fi, 'planks', x, 0.52, z, 1.3, 0.84, 0.8);
    for (const z of [-3.3, 3.3]) { addBox(fi, 'planksDark', -4.7, F1 + 0.25, z, 1.9, 0.5, 0.95); addBox(fi, 'canvas', -4.7, F1 + 0.56, z, 1.8, 0.14, 0.86, NC); }
    addBox(fi, 'planks', 0.5, F1 + 0.42, 3.4, 1.3, 0.84, 0.8); addBox(fi, 'planksDark', 1.5, F1 + 0.95, -3.9, 1.1, 1.9, 0.5);
    lampAt(fi, 0, 2.7, 0, 1.4); lampAt(fi, -1, 5.6, 0, 1.2);
    addBox(fi, 'lampN', 1.3, 2.5, -4.78, 0.2, 0.3, 0.2, NC); lamps.push({ x: fi.x(1.3, -5.4), y: YV + 2.2, z: fi.z(1.3, -5.4), i: 1.3 });
    // stable in the yard
    const fs = addShed(-24.5, 23, -Math.PI / 2, 7, 4.5);
    for (const [lx, lz] of [[-2.5, 1.1], [-1.3, 1.3], [2.3, 1.0]]) { const x = fs.x(lx, lz), z = fs.z(lx, lz); props.hay.push({ x, y: YV, z, yaw: lx }); colliders.push({ t: 1, x, z, r: 0.8, y0: YV - 0.2, y1: YV + 1.45, k: KIND.SAND }); }
  }

  // --- houses
  const HOUSES = [
    // north side of the main street (fronts face south), then the south side
    [-52, -14.5, Math.PI, 10, 7, 'plaster', 'tile'], [-36.5, -13.5, Math.PI, 9, 6.5, 'brick', 'shingle'],
    [45, -9, Math.PI, 9, 7, 'stone', 'shingle'], [57, -10, Math.PI, 8, 6.5, 'plasterR', 'tile'],
    [-52, 4.5, 0, 10, 7, 'plasterY', 'tile'], [-37, 5, 0, 9, 6.5, 'plaster', 'shingle'],
    [36, 13.5, 0, 10, 7, 'plasterY', 'shingle'], [52, 14, 0, 9, 6.5, 'brick', 'tile'],
    // along the back lanes
    [14.5, -34, 0, 9, 7, 'plasterR', 'tile'], [31, -33.5, 0, 10, 7, 'stone', 'shingle'], [48, -34, 0, 9, 6.5, 'plaster', 'tile'],
    [-48, 34, Math.PI, 9, 7, 'plaster', 'tile'], [-31, 33.5, Math.PI, 10, 7, 'stone', 'shingle'], [14.5, 34, Math.PI, 9, 7, 'plasterY', 'tile'], [31, 33.5, Math.PI, 10, 7, 'brick', 'shingle'], [49, 34, Math.PI, 9, 6.5, 'plaster', 'tile'],
    // inside the blocks and out among the fields
    [-52, 20, -Math.PI / 2, 8, 6.5, 'plasterR', 'shingle'], [24, -58, Math.PI, 11, 7.5, 'plaster', 'tile'], [-24, 60, 0, 9, 7, 'plaster', 'shingle'], [56, 57, Math.PI / 2, 8, 6.5, 'stone', 'tile'],
  ];
  for (const [x, z, yaw, w, d, wall, roof] of HOUSES) addHouse(x, z, yaw + (rnd() - 0.5) * 0.05, w, d, { wall, roof });
  // four tall houses close the plaza in; the main street squeezes between them, and the monument stands in the gap
  // (each quadrant is closed by two of them meeting at the corner, so the only ways in are the four street mouths).
  // Where two of them touch, their outer wall faces meet exactly: never the same wall twice in one place (that flickers),
  // and no slit between them either.
  const TOWN = [
    [26, -5.7, Math.PI, 14, 8, 3, { wall: 'plaster', blind: 'b' }], [23.5, -14.77, Math.PI / 2, 9.46, 9, 3, { wall: 'plasterY', blind: 'l' }], [11.33, -23, Math.PI, 14.66, 8, 2, { wall: 'plasterR', roof: 'slate', blind: 'l' }],
    [25, 13.9, 0, 10, 12, 3, { wall: 'plasterY', roof: 'slate' }], [11.73, 23, 0, 15.86, 8, 2, { wall: 'plaster', blind: 'r' }],
    [-26, -11.9, Math.PI, 10, 8, 3, { wall: 'plasterR' }], [-25, 10, 0, 12, 16.6, 2, { wall: 'plaster', roof: 'slate' }],
  ];
  for (const th of TOWN) {
    const hidden = (x, z) => TOWN.some((q) => { if (q === th) return false; const c = Math.cos(q[2]), s = Math.sin(q[2]), dx = x - q[0], dz = z - q[1]; return Math.abs(dx * c - dz * s) < q[3] / 2 + 0.2 && Math.abs(dx * s + dz * c) < q[4] / 2 + 0.2; });
    addTownhouse(th[0], th[1], th[2], th[3], th[4], th[5], { ...th[6], hidden });
  }
  addHouse(56, -22.5, Math.PI / 2, 9, 7, { wall: 'brick', roof: 'slate', kind: 'workshop', h: 3.3 });
  addBarn(42, 23.5, 0, 10.5, 8); addBarn(42, -60, Math.PI, 10.5, 8);
  addCottage(-60, -58, 0.3, 7, 6); addCottage(20, 62, -0.4, 7, 6);
  // north farm: cowshed, silos; south: windmill on its knoll
  { const fs = addShed(33, -71, Math.PI, 10, 5); for (const [lx, lz] of [[-3.2, 1.2], [-1.8, 1.4], [3.4, 1.1]]) { const x = fs.x(lx, lz), z = fs.z(lx, lz), y = heightAt(x, z); props.hay.push({ x, y, z, yaw: lx }); colliders.push({ t: 1, x, z, r: 0.8, y0: y - 0.2, y1: y + 1.45, k: KIND.SAND }); } }
  for (const [x, z, h] of [[52, -52, 7.5], [55.9, -53.4, 6.4]]) {
    const y = flattenPad(x, z, 2.6);
    pieces.push({ k: 'cyl', m: 'metal', x, y, z, r: 1.9, r2: 1.9, h }, { k: 'cyl', m: 'metalDark', x, y: y + h, z, r: 2.0, r2: 0.25, h: 1.2 });
    colliders.push({ t: 1, x, z, r: 1.9, y0: y - 0.3, y1: y + h + 0.6, k: KIND.METAL });
  }
  mills = [];
  {
    const x = -40, z = 66;
    forCells(x - 16, z - 16, x + 16, z + 16, (cx, cz, i) => { H[i] += 2.4 * (1 - smoothstep(4.5, 15, Math.hypot(cx - x, cz - z))); });
    const y = heightAt(x, z) - 0.3;
    sites.push({ x, z, r: 6.5 });
    pieces.push({ k: 'cyl', m: 'plaster', x, y, z, r: 3.3, r2: 2.3, h: 9.6 }, { k: 'cyl', m: ST, x, y, z, r: 3.5, r2: 3.4, h: 1.0 }, { k: 'cyl', m: 'shingle', x, y: y + 9.6, z, r: 2.6, r2: 0.2, h: 2.6 });
    colliders.push({ t: 1, x, z, r: 3.3, y0: y - 0.5, y1: y + 11, k: KIND.STONE });
    mills.push({ x, y: y + 9.0, z, yaw: -0.5, r: 7.2 });
    buildings.push({ kind: 'mill', x, z, yaw: 0, w: 6, d: 6, y0: y });
  }
  // wells
  for (const [x, z] of [[-44, 19], [38, -22], [33, -51]]) {
    const y = flattenPad(x, z, 2.2), fr = mkFrame(x, z, 0, y);
    pieces.push({ k: 'ring', m: ST, x, y: y - 0.1, z, r: 1.05, r2: 0.75, h: 0.95 }, { k: 'cyl', m: 'glass', x, y: y + 0.3, z, r: 0.78, r2: 0.78, h: 0.05 });
    colliders.push({ t: 1, x, z, r: 1.05, y0: y - 0.4, y1: y + 0.85, k: KIND.STONE });
    for (const s of [-1, 1]) addBox(fr, 'woodDark', s * 0.95, 1.2, 0, 0.12, 2.4, 0.12, NC);
    addBox(fr, 'woodDark', 0, 1.9, 0, 2.0, 0.1, 0.1, NC); for (const s of [-1, 1]) addBox(fr, 'shingle', 0, 2.5, s * 0.42, 2.5, 0.06, 1.0, { tilt: s * 0.6, collide: false });
  }
  // a pond south-east of the village (filled with water on the client, like the bigger craters)
  craters = [];
  const dig = (x, z, r, dep) => {
    craters.push({ x, z, r, dep });
    forCells(x - r * 1.8, z - r * 1.8, x + r * 1.8, z + r * 1.8, (cx, cz, i) => {
      const d = Math.hypot(cx - x, cz - z);
      if (d < r) carve[i] = Math.max(carve[i], dep * (1 - (d / r) * (d / r)));
      berm[i] = Math.max(berm[i], 0.2 * dep * smoothstep(r * 0.8, r * 1.05, d) * (1 - smoothstep(r * 1.1, r * 1.7, d)));
      mud[i] = Math.max(mud[i], 0.9 * (1 - smoothstep(r * 1.0, r * 1.75, d)));
    });
  };
  nearSite = (x, z, pad) => { for (const s of sites) if (Math.hypot(x - s.x, z - s.z) < s.r + pad) return true; return false; };
  craters.push({ x: -200, z: -200, r: 1, dep: 0 });           // (index 0 never holds water)
  dig(40, 64, 9.5, 1.5); sites.push({ x: 40, z: 64, r: 11 });
  // the war has reached the fields: a scatter of shell holes outside the village
  for (let n = 0; n < 60 && craters.length < 16; n++) {
    const x = (rnd() - 0.5) * 220, z = (rnd() < 0.5 ? -1 : 1) * (48 + rnd() * 34), r = 2.2 + rnd() * rnd() * 3.4;
    if (nearSite(x, z, r + 3) || roadDist(x, z) < r + 2) continue;
    dig(x, z, r, 0.3 * r);
  }
  // ploughed strips
  for (const [x0, z0, x1, z1] of [[-74, 48, -50, 80], [62, -80, 96, -50], [62, 50, 96, 80], [-96, -80, -68, -50]]) forCells(x0, z0, x1, z1, (x, z, i) => { if (!nearSite(x, z, 1) && roadDist(x, z) > 2) mud[i] = Math.max(mud[i], (Math.floor((z + 200) / 2) & 1) ? 0.5 : 0.16); });

  }
  // ---------------------------------------------------------------- finalize heights
  for (let i = 0; i < H.length; i++) H[i] = H[i] - carve[i] + berm[i];

  // ---------------------------------------------------------------- vegetation + rocks
  if (VILLAGE) {
  const inBuilding = (x, z, pad, skip) => {
    for (const b of buildings) {
      if (b === skip) continue;
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z, lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) < b.w / 2 + pad && Math.abs(lz) < b.d / 2 + pad) return true;
    }
    return false;
  };
  const inPaved = (x, z, pad) => paved.some(([x0, z0, x1, z1]) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad);
  const inCamp = (x, z, pad) => Math.hypot(Math.abs(x) - BASE_X, z) < 36 + pad;
  const blocked = (x, z, pad) => mudAt(x, z) > 0.3 || nearSite(x, z, pad) || roadDist(x, z) < 2.6 + pad * 0.3;
  trees = kit.trees;
  const treeAt = (x, z, type, s) => {
    const y = heightAt(x, z);
    trees.push({ x, y: y - 0.15, z, type, s, yaw: rnd() * 6.28 });
    colliders.push({ t: 1, x, z, r: (type ? 0.3 : 0.24) * s, y0: y - 0.5, y1: y + (type ? 7 : 9) * s, k: KIND.WOOD });
  };
  // woods close in on the north and south edges and behind both camps; inside the ring road only hand-placed trees
  for (let gz = -HD + 5; gz < HD - 5; gz += 5.4) for (let gx = -HW + 5; gx < HW - 5; gx += 5.4) {
    const x = gx + (rnd() - 0.5) * 5, z = gz + (rnd() - 0.5) * 5;
    if (Math.abs(x) < 70 && Math.abs(z) < 46) { rnd(); rnd(); continue; }
    const edge = smoothstep(62, 86, Math.abs(z)) * 0.55 + smoothstep(108, 126, Math.abs(x)) * 0.4;
    const n = fbm(x / 70 + 9, z / 70 + 3, 3, seed + 101);
    const p = smoothstep(0.52, 0.68, n + edge);
    const type = fbm(x / 100 + 3, z / 100 + 7, 2, seed + 55) + (rnd() - 0.5) * 0.3 > 0.5 ? 1 : 0;
    if (rnd() > p * 0.85 || blocked(x, z, 2.2) || inBuilding(x, z, 2.5) || inCamp(x, z, 0)) continue;
    treeAt(x, z, type, 0.75 + rnd() * 0.6);
  }
  // hand-placed: churchyard, gardens, the green by the square, the lanes
  for (const [x, z, s] of [[-29, -20.5, 1.1], [-17.5, -20.6, 0.95], [-54, -32.5, 1.15], [-42, -23.5, 0.9], [51.5, -2.5, 1.0], [33.5, -20, 1.1], 
    [-41, 14.5, 1.05], [-58.5, 12.5, 0.9], [33, 23.5, 0.95], [58, 26, 1.0], [-36.5, 24.5, 1.1], [6, 47.5, 1.0], [-6, -47.5, 1.05], [-60, -47, 1.0], [61, 47.5, 0.95], [-70, 30, 1.0], [70.5, -28, 1.05]])
    if (!inBuilding(x, z, 1.2) && roadDist(x, z) > 1.2) treeAt(x, z, 1, s);
  // orchard north-west of the village
  for (let x = -54; x <= -12; x += 6.2) for (let z = -72; z <= -50; z += 5.6) { const px = x + (rnd() - 0.5) * 0.8, pz = z + (rnd() - 0.5) * 0.8; if (!nearSite(px, pz, 1.5) && roadDist(px, pz) > 2 && rnd() > 0.12) treeAt(px, pz, 1, 0.5 + rnd() * 0.14); }
  // forest belt beyond the playable edge: scenery only (nobody can reach it, so no colliders)
  for (let gz = -HD - 44; gz <= HD + 44; gz += 5) for (let gx = -HW - 44; gx <= HW + 44; gx += 5) {
    const out = Math.max(Math.abs(gx) - (HW - 4), Math.abs(gz) - (HD - 4));
    if (out < 0 || out > 44 || rnd() > 0.8 - out * 0.009) continue;
    const x = gx + (rnd() - 0.5) * 4, z = gz + (rnd() - 0.5) * 4, inside = Math.abs(x) < HW && Math.abs(z) < HD;
    trees.push({ x, y: (inside ? heightAt(x, z) : rawHeight(x, z, seed) - 0.5) - 0.15, z, type: rnd() < 0.55 ? 0 : 1, s: 1.0 + rnd() * 0.75, yaw: rnd() * 6.28, far: 1 });
  }
  rocks = [];
  for (let n = 0; n < 46; n++) {
    const x = (rnd() - 0.5) * (WORLD.W - 16), z = (rnd() < 0.5 ? -1 : 1) * (46 + rnd() * 38), r = 0.6 + rnd() * rnd() * 2.2;
    if (blocked(x, z, r + 1.2) || inBuilding(x, z, r + 1)) continue;
    const y = heightAt(x, z), sy = 0.6 + rnd() * 0.35;
    rocks.push({ x, y: y - r * 0.25 * sy, z, r, sy, yaw: rnd() * 6.28, v: (rnd() * 4) | 0 });
    colliders.push({ t: 1, x, z, r: r * 0.82, y0: y - 1, y1: y + r * sy * 0.68, k: KIND.STONE });
  }

  // ---------------------------------------------------------------- set dressing (own RNG: everything above keeps its layout)
  const r2 = mulberry32(seed + 4242);
  const placed = [];   // {x,z,r} of large dressing props
  const clearOf = (x, z, r) => {
    for (const t of trees) if (Math.abs(t.x - x) < r + 1 && Math.abs(t.z - z) < r + 1) return false;
    for (const k of rocks) if (Math.hypot(k.x - x, k.z - z) < r + k.r) return false;
    for (const k of placed) if (Math.hypot(k.x - x, k.z - z) < r + k.r) return false;
    return true;
  };
  const free = (x, z, r, self) => Math.abs(x) < HW - 8 && Math.abs(z) < HD - 8 && roadDist(x, z) > r + 0.8 && !inBuilding(x, z, r + 0.5, self) && !inPaved(x, z, r) && !inCamp(x, z, r) && clearOf(x, z, r);
  const findSpot = (x0, z0, r, jit) => {
    for (let i = 0; i < 40; i++) {
      const x = x0 + (r2() - 0.5) * jit * (i ? 1 : 0), z = z0 + (r2() - 0.5) * jit * (i ? 1 : 0);
      if (!free(x, z, r)) continue;
      placed.push({ x, z, r });
      return { x, z, y: heightAt(x, z) };
    }
    return null;
  };
  const hayAt = (x, z) => { const y = heightAt(x, z); props.hay.push({ x, y, z, yaw: r2() * 6.28 }); colliders.push({ t: 1, x, z, r: 0.8, y0: y - 0.2, y1: y + 1.45, k: KIND.SAND }); placed.push({ x, z, r: 0.9 }); };
  const fenceLine = (x0, z0, x1, z1, skip = 0.12) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2.6)), yaw = Math.atan2(-(z1 - z0), x1 - x0);
    for (let i = 0; i < n; i++) {
      const a = (i + 0.5) / n, x = lerp(x0, x1, a), z = lerp(z0, z1, a);
      if (r2() < skip || roadDist(x, z) < 1.5 || inBuilding(x, z, 0.6) || inPaved(x, z, 0.5) || !clearOf(x, z, 0.6)) continue;
      const y = heightAt(x, z);
      props.fence.push({ x, y, z, yaw, len: len / n }); pushBoxCollider(x, y + 0.5, z, len / n, 1.2, 0.14, yaw, KIND.WOOD);
    }
  };
  const hedge = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 1.1));
    for (let i = 0; i < n; i++) { const a = (i + 0.5) / n, x = lerp(x0, x1, a), z = lerp(z0, z1, a); if (roadDist(x, z) > 1 && !inBuilding(x, z, 0.3) && !inPaved(x, z, 0.3)) props.bush.push({ x, y: heightAt(x, z) - 0.05, z, yaw: r2() * 6.28, s: 1.15 + r2() * 0.35, v: 0 }); }
  };
  const segDist = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, u = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(px - ax - u * dx, pz - az - u * dz); };
  const wallIf = (b, ax, az, bx, bz) => {      // yard wall in the house's own frame, dropped where it would cross a street or another house
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw), X = (lx, lz) => b.x + lx * c + lz * s, Z = (lx, lz) => b.z - lx * s + lz * c;
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 3));
    for (let i = 0; i < n; i++) {
      const a0 = i / n, a1 = (i + 1) / n, x0 = X(lerp(ax, bx, a0), lerp(az, bz, a0)), z0 = Z(lerp(ax, bx, a0), lerp(az, bz, a0)), x1 = X(lerp(ax, bx, a1), lerp(az, bz, a1)), z1 = Z(lerp(ax, bx, a1), lerp(az, bz, a1)), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      if (r2() < 0.16 || roadDist(mx, mz) < 1.6 || inBuilding(mx, mz, 1.0, b) || inPaved(mx, mz, 0.6) || !clearOf(mx, mz, 0.5) || forecourts.some((p) => segDist(p.x, p.z, x0, z0, x1, z1) < p.r)) continue;
      if (b.fenceKind === 1) { const y = heightAt(mx, mz), yaw = Math.atan2(-(z1 - z0), x1 - x0), len = Math.hypot(x1 - x0, z1 - z0); props.fence.push({ x: mx, y, z: mz, yaw, len }); pushBoxCollider(mx, y + 0.5, mz, len, 1.2, 0.14, yaw, KIND.WOOD); }
      else if (b.fenceKind === 2) hedge(x0, z0, x1, z1);
      else stoneWall(x0, z0, x1, z1, 1.1, 0);
    }
  };
  // every homestead gets a back yard (stone wall, fence or hedge), firewood, a barrel or two
  for (const b of buildings) {
    if (!['house', 'workshop', 'cabin'].includes(b.kind)) continue;
    const hw = b.w / 2, hd = b.d / 2, c = Math.cos(b.yaw), s = Math.sin(b.yaw), X = (lx, lz) => b.x + lx * c + lz * s, Z = (lx, lz) => b.z - lx * s + lz * c, dep = 4.2 + r2() * 2.2;
    b.fenceKind = (r2() * 3) | 0;
    wallIf(b, -hw - 1.2, hd + dep, hw + 1.2, hd + dep); wallIf(b, -hw - 1.2, hd - 1, -hw - 1.2, hd + dep); wallIf(b, hw + 1.2, hd - 1, hw + 1.2, hd + dep);
    { const x = X(hw * 0.4, hd + 0.75), z = Z(hw * 0.4, hd + 0.75); if (free(x, z, 0.9, b)) { props.woodpile.push({ x, y: b.y0, z, yaw: b.yaw + Math.PI / 2 }); pushBoxCollider(x, b.y0 + 0.55, z, 0.9, 1.1, 2.0, b.yaw, KIND.WOOD); placed.push({ x, z, r: 1.2 }); } }
    for (const [lx, lz] of [[-hw - 0.7, -hd + 0.5], [hw + 0.6, hd - 0.4]]) { const x = X(lx, lz), z = Z(lx, lz); if (r2() < 0.6 && free(x, z, 0.4, b)) { props.barrel.push({ x, y: heightAt(x, z), z, yaw: r2() * 6.28, s: 1 }); colliders.push({ t: 1, x, z, r: 0.34, y0: heightAt(x, z) - 0.2, y1: heightAt(x, z) + 0.92, k: KIND.METAL }); placed.push({ x, z, r: 0.5 }); } }
    if (r2() < 0.5) { const x = X(-hw * 0.3, hd + dep * 0.6), z = Z(-hw * 0.3, hd + dep * 0.6); if (free(x, z, 0.7, b)) { addCrate(x, z, r2() * 3, 0.9 + r2() * 0.3); placed.push({ x, z, r: 0.8 }); } }
    if (r2() < 0.35) { const x = X(hw * 0.2, hd + dep * 0.55), z = Z(hw * 0.2, hd + dep * 0.55); if (free(x, z, 1.6, b)) { props.cart.push({ x, y: heightAt(x, z), z, yaw: b.yaw + r2() * 2 }); pushBoxCollider(x, heightAt(x, z) + 0.6, z, 1.5, 1.2, 2.6, b.yaw, KIND.WOOD); placed.push({ x, z, r: 1.7 }); } }
    for (const sx of [-1, 1]) {      // a bush at each front corner, unless the front door is right there (narrow houses have it off-centre)
      const x = X(sx * (hw - 0.9), -hd - 0.9), z = Z(sx * (hw - 0.9), -hd - 0.9);
      if (r2() < 0.7 && roadDist(x, z) > 0.8 && !inPaved(x, z, 0.3)) { const bush = { x, y: heightAt(x, z) - 0.05, z, yaw: r2() * 6.28, s: 0.9 + r2() * 0.4, v: 1 }; if (!doors.some((q) => Math.hypot(q.x - x, q.z - z) < 1.6)) props.bush.push(bush); }
    }
  }
  // street lamps: main street, square, lane corners, church and farm
  for (const [x, side] of [[-60, 1], [-40, -1], [-27, 1], [27, -1], [42, 1], [60, -1]]) lampPost(x, roadZ(x) + side * 4.4, side > 0 ? Math.PI / 2 : -Math.PI / 2);
  for (const [x, z, yaw] of [[-14.5, -12.5, -Math.PI / 4], [14.5, -12.5, -Math.PI * 0.75], [14.5, 12.5, Math.PI * 0.75], [-14.5, 12.5, Math.PI / 4], [-60.8, -37, -Math.PI * 0.75], [60.8, -37, -Math.PI / 4], [-60.8, 37, Math.PI * 0.75], [60.8, 37, Math.PI / 4],
    [3.6, -39, Math.PI], [-3.6, 39, 0], [-30, -45.4, Math.PI / 2], [30, 45.4, -Math.PI / 2], [30, -45.4, Math.PI / 2], [-30, 45.4, -Math.PI / 2], [3.6, -60, Math.PI], [-3.6, 60, 0], [-35.2, -19.4, 0]]) lampPost(x, z, yaw);
  // telegraph line along the main street
  let poleI = 0;
  for (let x = -50; x <= 50; x += 20, poleI++) {
    if (Math.abs(x) < 34) continue;
    const z = roadZ(x) - 5.3, y = heightAt(x, z) + (inPaved(x, z, 0) ? 0.1 : 0);
    if (inBuilding(x, z, 0.8)) continue;
    props.telepole.push({ x, y, z, i: poleI, yaw: Math.atan2(-(roadZ(x + 1) - roadZ(x - 1)), 2) + Math.PI / 2, h: 7.6, lean: (r2() - 0.5) * 0.05, broken: false });
    colliders.push({ t: 1, x, z, r: 0.16, y0: y - 0.3, y1: y + 7.6, k: KIND.WOOD }); placed.push({ x, z, r: 0.5 });
  }
  // what the fighting left behind
  const wreck = (type, x, z, yaw, burn) => {
    const half = type === 'tank' ? [1.75, 1.2, 3.5] : [1.25, 1.3, 3.2], y = heightAt(x, z) - 0.12;
    props.wreck.push({ type, x, y, z, yaw, burn, tilt: (r2() - 0.5) * 0.14 });
    pushBoxCollider(x, y + half[1], z, half[0] * 2, half[1] * 2, half[2] * 2, yaw, KIND.METAL);
    if (type === 'tank') colliders.push({ t: 1, x, z, r: 1.3, y0: y + 2, y1: y + 3.0, k: KIND.METAL });
    if (burn) fires.push({ x, y: y + (type === 'tank' ? 2.3 : 1.9), z, s: type === 'tank' ? 1.25 : 1 });
    placed.push({ x, z, r: 3.8 });
  };
  wreck('tank', 56, -47.6, Math.PI / 2 + 0.1, true); wreck('tank', -60.5, 26, 0.04, false); wreck('truck', -72.6, 15, 1.1, true); wreck('truck', 72.6, -15.5, 4.3, false); wreck('tank', 8, -52, 1.9, false); wreck('truck', -7, 52.5, 0.3, true);
  { const y = YV; props.truck.push({ x: 37.5, y, z: -3.2, yaw: Math.PI / 2 + 0.06, team: 0 }); pushBoxCollider(37.5, y + 1.35, -3.2, 2.5, 2.7, 6.6, Math.PI / 2 + 0.06, KIND.METAL); placed.push({ x: 37.5, z: -3.2, r: 3.6 }); }
  // sandbag positions the defenders threw up at the street corners (the two by the camps stand back from the main street:
  // the tank track from each depot joins the street there)
  for (const [x0, z0, x1, z1] of [[-63, -11.4, -63, -15.8], [63, 11.4, 63, 15.8], [-16.4, -9, -16.4, -12.6], [16.4, 9, 16.4, 12.6], [-62, -35, -62, -31], [62, 35, 62, 31], [-62, 36.5, -62, 32.5], [62, -36.5, 62, -32.5]]) addSandbagRow(x0, z0, x1, z1, 3);
  // carts, crates and barrels around the square and the yards
  for (const [x, z, yaw] of [[13.6, -8.6, 0.5], [46, 17, 0.3]]) if (free(x, z, 1.4)) { props.cart.push({ x, y: heightAt(x, z), z, yaw }); pushBoxCollider(x, heightAt(x, z) + 0.6, z, 1.5, 1.2, 2.6, yaw, KIND.WOOD); placed.push({ x, z, r: 1.7 }); }
  for (const [x, z, s] of [[-33.2, -8.6, 1.1], [32.4, 8.8, 1]]) { props.crate.push({ x, y: heightAt(x, z) + (inPaved(x, z, 0) ? 0.1 : 0), z, yaw: x * 0.7, s }); pushBoxCollider(x, heightAt(x, z) + 0.45 * s + 0.05, z, 0.9 * s, 0.9 * s + 0.1, 0.9 * s, x * 0.7, KIND.WOOD); placed.push({ x, z, r: 0.8 }); }
  for (const [x, z] of [[-33.6, 1.2], [44, -3.8]]) { const y = heightAt(x, z) + (inPaved(x, z, 0) ? 0.1 : 0); props.barrel.push({ x, y, z, yaw: x, s: 1 }); colliders.push({ t: 1, x, z, r: 0.34, y0: y - 0.2, y1: y + 0.92, k: KIND.METAL }); placed.push({ x, z, r: 0.5 }); }
  // farm paddocks and field boundaries, hay in the fields
  fenceLine(49.5, -72, 62, -72); fenceLine(62, -72, 62, -58, 0.2); fenceLine(49.5, -72, 49.5, -66); fenceLine(16, -50, 16, -66); fenceLine(-74, 48, -50, 48, 0.25); fenceLine(-50, 48, -50, 80, 0.2); fenceLine(62, 50, 62, 80, 0.2); fenceLine(-12, -49, -56, -49, 0.3); fenceLine(26, 52, 52, 50, 0.3);
  for (const [cx, cz, n] of [[-62, 62, 6], [78, -66, 5], [78, 64, 5], [-82, -64, 4], [46, -68, 3], [8, 68, 4]]) for (let i = 0; i < n; i++) { const p = findSpot(cx, cz, 0.9, 20); if (p) { props.hay.push({ ...p, yaw: r2() * 6.28 }); colliders.push({ t: 1, x: p.x, z: p.z, r: 0.8, y0: p.y - 0.2, y1: p.y + 1.45, k: KIND.SAND }); } }
  // fallen timber and undergrowth
  for (let n = 0; n < 120; n++) {
    const p = findSpot((r2() - 0.5) * 240, (r2() < 0.5 ? -1 : 1) * (48 + r2() * 36), 1.4, 0); if (!p) continue;
    if (r2() < 0.5) { const len = 2.2 + r2() * 2.6, r = 0.16 + r2() * 0.12, yaw = r2() * 6.28; props.log.push({ ...p, yaw, len, r }); pushBoxCollider(p.x, p.y + r * 0.8, p.z, len, r * 1.7, r * 2, yaw, KIND.WOOD); }
    else { const s = 0.7 + r2() * 0.6; props.stump.push({ ...p, yaw: r2() * 6.28, s }); colliders.push({ t: 1, x: p.x, z: p.z, r: 0.35 * s, y0: p.y - 0.3, y1: p.y + 0.6 * s, k: KIND.WOOD }); }
  }
  for (let n = 0; n < 3200; n++) {
    const x = (r2() - 0.5) * (WORLD.W - 10), z = (r2() - 0.5) * (WORLD.D - 10), inner = Math.abs(x) < 70 && Math.abs(z) < 46;
    if (inner && r2() < 0.6) continue;
    if (mudAt(x, z) > 0.3 || roadDist(x, z) < 1.2 || inBuilding(x, z, 0.5) || inCamp(x, z, -4) || fbm(x / 26 + 4, z / 26 + 8, 2, seed + 77) < (inner ? 0.5 : 0.42)) continue;
    props.bush.push({ x, y: heightAt(x, z) - 0.05, z, yaw: r2() * 6.28, s: 0.7 + r2() * 0.9, v: r2() < 0.3 ? 1 : 0 });
  }
  for (const [x, s] of [[-64, 1], [64, -1]]) { const z = roadZ(x) - 5.6 * s; if (free(x, z, 0.5)) props.sign.push({ x, y: heightAt(x, z), z, yaw: s > 0 ? Math.PI / 2 : -Math.PI / 2, team: s > 0 ? 0 : 1 }); }

  }
  else trees = kit.trees;

  // ---------------------------------------------------------------- spatial hash
  const grid = Array.from({ length: GX * GZ }, () => []);
  const cellOf = (x, z) => clamp(Math.floor((z + HD) / CELL), 0, GZ - 1) * GX + clamp(Math.floor((x + HW) / CELL), 0, GX - 1);
  colliders.forEach((c, i) => {
    c.i = i;
    const ex = c.t ? c.r : Math.abs(c.hx * c.c) + Math.abs(c.hz * c.s), ez = c.t ? c.r : Math.abs(c.hx * c.s) + Math.abs(c.hz * c.c);
    const a = clamp(Math.floor((c.x - ex + HW) / CELL), 0, GX - 1), b = clamp(Math.floor((c.x + ex + HW) / CELL), 0, GX - 1);
    const d = clamp(Math.floor((c.z - ez + HD) / CELL), 0, GZ - 1), e = clamp(Math.floor((c.z + ez + HD) / CELL), 0, GZ - 1);
    for (let iz = d; iz <= e; iz++) for (let ix = a; ix <= b; ix++) grid[iz * GX + ix].push(c);
  });


  // ================================================================ queries
  const pt = { x: 0, z: 0 };
  function pushOutBox(px, pz, r, b) {
    const dx = px - b.x, dz = pz - b.z;
    let lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
    const qx = clamp(lx, -b.hx, b.hx), qz = clamp(lz, -b.hz, b.hz);
    const ex = lx - qx, ez = lz - qz, d2 = ex * ex + ez * ez;
    if (d2 >= r * r) return false;
    if (d2 > 1e-9) { const d = Math.sqrt(d2), k = (r - d) / d; lx += ex * k; lz += ez * k; }
    else {
      const ox = b.hx - Math.abs(lx), oz = b.hz - Math.abs(lz);
      if (ox < oz) lx = (lx < 0 ? -1 : 1) * (b.hx + r); else lz = (lz < 0 ? -1 : 1) * (b.hz + r);
    }
    pt.x = b.x + lx * b.c + lz * b.s; pt.z = b.z - lx * b.s + lz * b.c;
    return true;
  }
  // Resolve a vertical cylinder (feet at p.y) against static colliders. Mutates p.x / p.z.
  const limit = bund ? bund.limit : null;   // map-specific edge of the walkable world (the quay: nobody wades into the Huangpu)
  function collide(p, r, h, stepH) {
    let hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      const a = clamp(Math.floor((p.x - r + HW) / CELL), 0, GX - 1), b = clamp(Math.floor((p.x + r + HW) / CELL), 0, GX - 1);
      const c = clamp(Math.floor((p.z - r + HD) / CELL), 0, GZ - 1), d = clamp(Math.floor((p.z + r + HD) / CELL), 0, GZ - 1);
      for (let iz = c; iz <= d; iz++) for (let ix = a; ix <= b; ix++) {
        const list = grid[iz * GX + ix];
        for (let n = 0; n < list.length; n++) {
          const o = list[n];
          if (o.off || p.y + stepH >= o.y1 || p.y + h <= o.y0) continue;
          if (o.t === 0) { if (pushOutBox(p.x, p.z, r, o)) { p.x = pt.x; p.z = pt.z; any = true; } }
          else {
            const dx = p.x - o.x, dz = p.z - o.z, rr = r + o.r, d2 = dx * dx + dz * dz;
            if (d2 < rr * rr) { const dd = Math.sqrt(d2) || 0.001; p.x = o.x + (dx / dd) * rr; p.z = o.z + (dz / dd) * rr; any = true; }
          }
        }
      }
      if (!any) break;
      hit = true;
    }
    p.x = clamp(p.x, -BOUND_X, BOUND_X); p.z = clamp(p.z, -BOUND_Z, BOUND_Z);
    if (limit) limit(p, r);
    return hit;
  }
  const inside = (o, x, z, pad) => {
    if (o.t === 1) { const dx = x - o.x, dz = z - o.z, rr = o.r + pad; return dx * dx + dz * dz < rr * rr; }
    const dx = x - o.x, dz = z - o.z, lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c;
    return Math.abs(lx) < o.hx + pad && Math.abs(lz) < o.hz + pad;
  };
  // Highest walkable surface at (x,z) not above y + stepH.
  function groundAt(x, z, y, stepH) {
    let g = heightAt(x, z);
    const list = grid[cellOf(x, z)];
    for (let n = 0; n < list.length; n++) {
      const o = list[n];
      if (!o.off && o.y1 > g && o.y1 <= y + stepH && inside(o, x, z, 0.12)) g = o.y1;
    }
    return g;
  }
  // Lowest collider underside above y (for head bumps).
  function ceilingAt(x, z, y) {
    let c = Infinity;
    const list = grid[cellOf(x, z)];
    for (let n = 0; n < list.length; n++) { const o = list[n]; if (!o.off && o.y0 >= y && o.y0 < c && inside(o, x, z, 0.1)) c = o.y0; }
    return c;
  }

  const stamp = new Uint32Array(colliders.length);
  let rayId = 0;
  const hitOut = { t: 0, nx: 0, ny: 1, nz: 0, k: 0 };
  function rayBox(o, ox, oy, oz, dx, dy, dz, tMax) {
    const rx = ox - o.x, rz = oz - o.z;
    const lox = rx * o.c - rz * o.s, loz = rx * o.s + rz * o.c, ldx = dx * o.c - dz * o.s, ldz = dx * o.s + dz * o.c;
    let t0 = 0, t1 = tMax, axis = -1, sign = 0;
    // x slab
    if (Math.abs(ldx) < 1e-9) { if (lox < -o.hx || lox > o.hx) return -1; }
    else { let a = (-o.hx - lox) / ldx, b = (o.hx - lox) / ldx, sg = -1; if (a > b) { const q = a; a = b; b = q; sg = 1; } if (a > t0) { t0 = a; axis = 0; sign = sg; } if (b < t1) t1 = b; if (t0 > t1) return -1; }
    if (Math.abs(dy) < 1e-9) { if (oy < o.y0 || oy > o.y1) return -1; }
    else { let a = (o.y0 - oy) / dy, b = (o.y1 - oy) / dy, sg = -1; if (a > b) { const q = a; a = b; b = q; sg = 1; } if (a > t0) { t0 = a; axis = 1; sign = sg; } if (b < t1) t1 = b; if (t0 > t1) return -1; }
    if (Math.abs(ldz) < 1e-9) { if (loz < -o.hz || loz > o.hz) return -1; }
    else { let a = (-o.hz - loz) / ldz, b = (o.hz - loz) / ldz, sg = -1; if (a > b) { const q = a; a = b; b = q; sg = 1; } if (a > t0) { t0 = a; axis = 2; sign = sg; } if (b < t1) t1 = b; if (t0 > t1) return -1; }
    if (axis < 0) return -1; // origin inside
    if (axis === 0) { hitOut.nx = sign * o.c; hitOut.ny = 0; hitOut.nz = -sign * o.s; }
    else if (axis === 1) { hitOut.nx = 0; hitOut.ny = sign; hitOut.nz = 0; }
    else { hitOut.nx = sign * o.s; hitOut.ny = 0; hitOut.nz = sign * o.c; }
    return t0;
  }
  function rayCyl(o, ox, oy, oz, dx, dy, dz, tMax) {
    const rx = ox - o.x, rz = oz - o.z, a = dx * dx + dz * dz;
    if (a > 1e-9) {
      const b = rx * dx + rz * dz, c = rx * rx + rz * rz - o.r * o.r, disc = b * b - a * c;
      if (disc < 0) return -1;
      const t = (-b - Math.sqrt(disc)) / a;
      if (t >= 0 && t < tMax) {
        const y = oy + dy * t;
        if (y >= o.y0 && y <= o.y1) { hitOut.nx = (rx + dx * t) / o.r; hitOut.ny = 0; hitOut.nz = (rz + dz * t) / o.r; return t; }
      }
    }
    if (dy < -1e-6 && oy > o.y1) {
      const t = (o.y1 - oy) / dy;
      if (t < tMax) { const px = rx + dx * t, pz = rz + dz * t; if (px * px + pz * pz <= o.r * o.r) { hitOut.nx = 0; hitOut.ny = 1; hitOut.nz = 0; return t; } }
    }
    return -1;
  }
  const res = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, k: 0, o: null };   // o: the collider that was hit (null = terrain)

  // Ray against terrain + static colliders. (dx,dy,dz) must be normalized. Returns a shared result object or null.
  function raycast(ox, oy, oz, dx, dy, dz, maxDist) {
    let best = maxDist, found = false, bnx = 0, bny = 1, bnz = 0, bk = 0, bo = null;
    // terrain: adaptive march + bisection
    {
      let t = 0, pt0 = 0;
      while (t < best) {
        const x = ox + dx * t, z = oz + dz * t;
        if (Math.abs(x) > HW + 40 || Math.abs(z) > HD + 40) break;
        const y = oy + dy * t, h = heightAt(x, z);
        if (y < h) {
          let lo = pt0, hi = t;
          for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (oy + dy * m < heightAt(ox + dx * m, oz + dz * m)) hi = m; else lo = m; }
          if (hi < best) {
            best = hi; found = true; bk = KIND.DIRT; bo = null;
            const hx = ox + dx * hi, hz = oz + dz * hi;
            const gx = heightAt(hx + 0.5, hz) - heightAt(hx - 0.5, hz), gz = heightAt(hx, hz + 0.5) - heightAt(hx, hz - 0.5);
            const l = Math.hypot(gx, 1, gz); bnx = -gx / l; bny = 1 / l; bnz = -gz / l;
          }
          break;
        }
        pt0 = t;
        t += clamp((y - h) * 0.45, 0.4, 6);
      }
    }
    // colliders: 2D DDA through the hash grid
    {
      rayId++;
      let cx = Math.floor((ox + HW) / CELL), cz = Math.floor((oz + HD) / CELL);
      const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
      const idx_ = Math.abs(dx) > 1e-9 ? 1 / Math.abs(dx) : 1e12, idz_ = Math.abs(dz) > 1e-9 ? 1 / Math.abs(dz) : 1e12;
      let tx = ((dx > 0 ? (cx + 1) * CELL - HW - ox : ox - (cx * CELL - HW))) * idx_;
      let tz = ((dz > 0 ? (cz + 1) * CELL - HD - oz : oz - (cz * CELL - HD))) * idz_;
      let tEnter = 0;
      for (let guard = 0; guard < 400; guard++) {
        if (cx >= 0 && cx < GX && cz >= 0 && cz < GZ) {
          const list = grid[cz * GX + cx];
          for (let n = 0; n < list.length; n++) {
            const o = list[n];
            if (stamp[o.i] === rayId) continue;
            stamp[o.i] = rayId;
            if (o.off) continue;
            const t = o.t === 0 ? rayBox(o, ox, oy, oz, dx, dy, dz, best) : rayCyl(o, ox, oy, oz, dx, dy, dz, best);
            if (t >= 0 && t < best) { best = t; found = true; bnx = hitOut.nx; bny = hitOut.ny; bnz = hitOut.nz; bk = o.k; bo = o; }
          }
        } else if ((cx < 0 && sx < 0) || (cx >= GX && sx > 0) || (cz < 0 && sz < 0) || (cz >= GZ && sz > 0)) break;
        if (tx < tz) { tEnter = tx; tx += CELL * idx_; cx += sx; } else { tEnter = tz; tz += CELL * idz_; cz += sz; }
        if (tEnter > best) break;
      }
    }
    if (!found) return null;
    res.t = best; res.x = ox + dx * best; res.y = oy + dy * best; res.z = oz + dz * best;
    res.nx = bnx; res.ny = bny; res.nz = bnz; res.k = bk; res.o = bo;
    return res;
  }
  function los(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz);
    if (len < 0.01) return true;
    return !raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.25);
  }
  // ---- door / window state (the server owns it and tells every client)
  const breakDoor = (i, broken = true) => { const d = doors[i]; if (d) { d.broken = !!broken; d.col.off = d.broken; } };
  const breakWindow = (i, broken = true) => { const g = windows[i]; if (g) { g.broken = !!broken; g.col.off = g.broken; } };
  const resetFittings = () => { for (const d of doors) breakDoor(d.i, false); for (const g of windows) breakWindow(g.i, false); };


  // ---------------------------------------------------------------- NPC routes through the village (ordered team 0 camp -> team 1 camp)
  // Each waypoint carries the half width NPCs may spread over (w) and the across-the-street direction (nx, nz).
  const R = (x) => roadZ(x);
  const ROUTES = bund ? bund.routes : [
    // main street, passing the fountain on either side
    [[-72, -1.5], [-64, R(-64), 2.2, 1], [-44, R(-44)], [-24, R(-24), 1.6], [-13.5, -6, 1.4], [0, -10.2, 1.5, 1], [13.5, -2.6, 1.4], [24, R(24), 1.6], [44, R(44)], [64, R(64), 2.2, 1], [72, 1.5]],
    [[-72, -1.5], [-64, R(-64), 2.2], [-44, R(-44)], [-24, R(-24), 1.6], [-13.5, 2.6, 1.4], [0, 10.2, 1.5, 1], [13.5, 6, 1.4], [24, R(24), 1.6], [44, R(44)], [64, R(64), 2.2], [72, 1.5]],
    // north lane / south lane
    [[-72, -1.5], [-66, -9, 1.4], [-66, -37, 1.4, 1], [-61, -42, 1.2], [-33, -42, 1.6], [-4, -42, 1.6, 1], [33, -42, 1.6], [61, -42, 1.2, 1], [66, -37, 1.4], [66, -3, 1.4], [72, 1.5]],
    [[-72, -1.5], [-66, 3, 1.4], [-66, 37, 1.4, 1], [-61, 42, 1.2], [-33, 42, 1.6], [4, 42, 1.6, 1], [33, 42, 1.6], [61, 42, 1.2, 1], [66, 37, 1.4], [66, 11, 1.4], [72, 1.5]],
    // north lane, down the cross street, over the square, out along the south lane — and the mirror image
    [[-72, -1.5], [-66, -9, 1.4], [-66, -37, 1.4], [-61, -42, 1.2], [-33, -42, 1.6], [-3, -42, 1.2], [0, -37, 1.4], [0, -17.5, 1.3, 1], [-9.6, -5, 1.2], [-9.6, 5, 1.2], [0, 17.5, 1.3, 1], [0, 37, 1.4], [3, 42, 1.2], [33, 42, 1.6], [61, 42, 1.2], [66, 37, 1.4], [66, 11, 1.4], [72, 1.5]],
    [[-72, -1.5], [-66, 3, 1.4], [-66, 37, 1.4], [-61, 42, 1.2], [-33, 42, 1.6], [-3, 42, 1.2], [0, 37, 1.4], [0, 17.5, 1.3, 1], [9.6, 5, 1.2], [9.6, -5, 1.2], [0, -17.5, 1.3, 1], [0, -37, 1.4], [3, -42, 1.2], [33, -42, 1.6], [61, -42, 1.2], [66, -37, 1.4], [66, -3, 1.4], [72, 1.5]],
  ];
  const lanes = ROUTES.map((pts) => pts.map(([x, z, w = 2.0, hold = 0], i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    return { x, z, y: groundAt(x, z, heightAt(x, z) + 3.6, 0.6), w, hold: !!hold, nx: -dz / l, nz: dx / l };
  }));


  const W = {
    seed, heights: H, mud, NX, NZ, HW, HD,
    heightAt, surfaceAt, mudAt, groundAt, ceilingAt, collide, raycast, los,
    trenches, pieces, sandbags, props, trees, rocks, colliders, bases, lanes, fieldSites: [], buildings, fires, craters, under, roads, lamps, mills,
    doors, windows, breakDoor, breakWindow, resetFittings,
    openings: openings.map((o) => ({ ...o, bare: !trimmed.has(o.key) })),
    map, north: 0, sunYaw: 0, ...(bund ? bund.extra : null),
  };
  // Over open water "the surface" is the water, not the river bed: it is what an air-raid bomb goes off on (server/airstrike.js
  // and the client both ask surfaceAt). Nobody can stand there, so nothing else notices.
  if (W.water) { const wz = W.water.z, wl = W.water.level; W.surfaceAt = (x, z) => (z > wz ? Math.max(surfaceAt(x, z), wl) : surfaceAt(x, z)); }
  return W;
}
