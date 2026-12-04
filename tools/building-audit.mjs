// Building geometry audit for NOVA FRONT. Run it after any change to the buildings in shared/world.js:
//   node tools/building-audit.mjs [fpsRoot] [--map=bund] [--leaks] [--verbose] [--legacy]
// 1. coplanar, same-facing, overlapping, exposed faces of different materials -> z-fighting (flicker). Always run; a clean
//    map reports only a handful of pairs a few centimetres across.
// 2. --leaks (about 4 minutes): rays from inside every building that reach the open air without crossing a designed
//    opening -> gaps / light leaks. The only expected hits are the "floor" stairwells of the church crypt and the inn cellar.
// --legacy audits the map as the renderer drew it before gables were solid prisms and walls took world-space UVs.
// (writes shared/__audit_world.mjs for a moment and removes it again; .mjs, so the server's file watcher ignores it)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const args = process.argv.slice(2), LEGACY = args.includes('--legacy');
const root = path.resolve(args.find((a) => !a.startsWith('--')) || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const TRI_SOLID = !LEGACY, WORLD_UV = !LEGACY, DO_LEAKS = args.includes('--leaks'), VERBOSE = args.includes('--verbose');

// ---------------------------------------------------------------- load the world with openings instrumented
let src = fs.readFileSync(path.join(root, 'shared/world.js'), 'utf8');
let hooks = 0;
src = src.replace(/const wallXOpen = \(fr, m, x0, x1, lz, y0, y1, t, o\) => \{/, (s) => { hooks++; return s + " if (o) (globalThis.__OPEN ||= []).push({ fr, ax: 'x', at: lz, t, a: o.a, b: o.b, y0: o.y0, y1: o.y1 });"; });
src = src.replace(/const wallZOpen = \(fr, m, lx, z0, z1, y0, y1, t, o\) => \{/, (s) => { hooks++; return s + " if (o) (globalThis.__OPEN ||= []).push({ fr, ax: 'z', at: lx, t, a: o.a, b: o.b, y0: o.y0, y1: o.y1 });"; });
if (hooks !== 2) console.warn('WARNING: could not instrument wall openings (' + hooks + '/2)');
const tmp = path.join(root, 'shared/__audit_world.mjs');
fs.writeFileSync(tmp, src);
globalThis.__OPEN = [];
const { createWorld } = await import(pathToFileURL(tmp).href + '?t=' + Date.now());
const MAP = (args.find((a) => a.startsWith('--map=')) || '--map=village').slice(6);      // --map=bund: the second battlefield (the leak test knows the village's buildings only)
const world = createWorld(undefined, MAP);
fs.unlinkSync(tmp);
const OPEN = globalThis.__OPEN;

// ---------------------------------------------------------------- collect render boxes (generator pieces + client-side trim)
const boxes = [], tris = [], cyls = [];
for (const p of world.pieces) {
  if (p.k === 'box') boxes.push({ ...p, tilt: p.tilt || 0 });
  else if (p.k === 'tri') tris.push(p);
  else if (p.k === 'cyl') cyls.push({ x: p.x, z: p.z, y0: p.y, y1: p.y + p.h, r: Math.max(p.r, p.r2 ?? p.r) });
}
{
  const sc = fs.readFileSync(path.join(root, 'client/js/gfx/scenery.js'), 'utf8');
  const a = sc.indexOf('  const win = (b, ax, wall'), b = sc.indexOf('  for (const m in buckets)');
  if (a < 0 || b < 0) { /* no client-side trim in this build */ }
  else {
    const deco = (bd, m, lx, ly, lz, sx, sy, sz, rot = 0, tilt = 0) => { const c = Math.cos(bd.yaw), s = Math.sin(bd.yaw); boxes.push({ k: 'box', m, x: bd.x + lx * c + lz * s, y: bd.y0 + ly, z: bd.z - lx * s + lz * c, sx, sy, sz, yaw: bd.yaw + rot, tilt, deco: 1 }); };
    try { new Function('world', 'deco', sc.slice(a, b))(world, deco); } catch (e) { console.warn('WARNING: client trim block failed: ' + e.message); }
  }
}
boxes.forEach((b, i) => { b.i = i; b.cy = Math.cos(b.yaw); b.sy_ = Math.sin(b.yaw); b.ct = Math.cos(b.tilt); b.st = Math.sin(b.tilt); });

// world -> box local (Euler YXZ: yaw about Y, then tilt about local X)
const toLocal = (b, x, y, z, out) => {
  const dx = x - b.x, dy = y - b.y, dz = z - b.z;
  const x1 = dx * b.cy - dz * b.sy_, z1 = dx * b.sy_ + dz * b.cy;        // undo yaw
  out[0] = x1; out[1] = dy * b.ct + z1 * b.st; out[2] = -dy * b.st + z1 * b.ct;   // undo tilt
};
const dirLocal = (b, dx, dy, dz, out) => { const x1 = dx * b.cy - dz * b.sy_, z1 = dx * b.sy_ + dz * b.cy; out[0] = x1; out[1] = dy * b.ct + z1 * b.st; out[2] = -dy * b.st + z1 * b.ct; };
const L = [0, 0, 0], D = [0, 0, 0];
const inBox = (b, x, y, z, pad = 0) => { toLocal(b, x, y, z, L); return Math.abs(L[0]) < b.sx / 2 + pad && Math.abs(L[1]) < b.sy / 2 + pad && Math.abs(L[2]) < b.sz / 2 + pad; };
// gable prism: local x across the thickness, z along the base, y up
const triLocal = (p, x, y, z, out) => { const c = Math.cos(p.yaw), s = Math.sin(p.yaw), dx = x - p.x, dz = z - p.z; out[0] = dx * c - dz * s; out[1] = y - p.y; out[2] = dx * s + dz * c; };
const inTri = (p, x, y, z) => { triLocal(p, x, y, z, L); return Math.abs(L[0]) < p.t / 2 && L[1] > 0 && L[1] < p.h * (1 - Math.abs(L[2]) / (p.w / 2)); };

// spatial hash over XZ
const CELL = 4, hash = new Map(), key = (ix, iz) => ix * 4096 + iz;
const addHash = (o, x, z, r) => { for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix++) for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz++) { const k = key(ix, iz); let l = hash.get(k); if (!l) hash.set(k, (l = [])); l.push(o); } };
for (const b of boxes) addHash(b, b.x, b.z, Math.hypot(b.sx, b.sy, b.sz) / 2);
for (const t of tris) { t.tri = 1; addHash(t, t.x, t.z, t.w / 2 + t.t); }
for (const c of cyls) { c.cyl = 1; addHash(c, c.x, c.z, c.r); }
const solidAt = (x, y, z, skipA, skipB) => {
  const l = hash.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!l) return null;
  for (const o of l) {
    if (o === skipA || o === skipB) continue;
    if (o.tri) { if (TRI_SOLID && inTri(o, x, y, z)) return o; }
    else if (o.cyl) { if (y > o.y0 && y < o.y1 && Math.hypot(x - o.x, z - o.z) < o.r) return o; }
    else if (inBox(o, x, y, z, 1e-4)) return o;
  }
  return null;
};

const bldOf = (x, z, pad = 2.5) => {
  let best = null, bd = 1e9;
  for (const b of world.buildings) {
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z, lx = dx * c - dz * s, lz = dx * s + dz * c;
    const d = Math.max(Math.abs(lx) - b.w / 2, Math.abs(lz) - b.d / 2);
    if (d < pad && d < bd) { bd = d; best = { b, lx, lz }; }
  }
  return best;
};

// ---------------------------------------------------------------- 1. coplanar faces
{
  const HALF = Math.PI / 2, groups = new Map();
  for (const b of boxes) {
    if (Math.abs(b.tilt) > 1e-6) continue;
    let a = b.yaw % HALF; if (a < 0) a += HALF; if (a > HALF - 1e-5) a = 0;
    const gk = Math.round(a * 1e4), odd = Math.abs(Math.round((b.yaw - a) / HALF)) % 2 === 1;
    const ca = Math.cos(a), sa = Math.sin(a), X = b.x * ca - b.z * sa, Z = b.x * sa + b.z * ca, ex = (odd ? b.sz : b.sx) / 2, ez = (odd ? b.sx : b.sz) / 2, ey = b.sy / 2;
    const lo = [X - ex, b.y - ey, Z - ez], hi = [X + ex, b.y + ey, Z + ez];
    let g = groups.get(gk); if (!g) groups.set(gk, (g = { a, ca, sa, faces: [] }));
    for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) g.faces.push({ b, ax, sg, p: sg > 0 ? hi[ax] : lo[ax], lo, hi });
  }
  const EPS = 0.012, found = [];
  for (const g of groups.values()) {
    const by = new Map();
    for (const f of g.faces) { const k = f.ax * 2 + (f.sg > 0 ? 1 : 0); let l = by.get(k); if (!l) by.set(k, (l = [])); l.push(f); }
    for (const list of by.values()) {
      list.sort((u, v) => u.p - v.p);
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].p - list[i].p <= EPS; j++) {
        const A = list[i], B = list[j], ax = A.ax, u = (ax + 1) % 3, v = (ax + 2) % 3;
        const u0 = Math.max(A.lo[u], B.lo[u]), u1 = Math.min(A.hi[u], B.hi[u]), v0 = Math.max(A.lo[v], B.lo[v]), v1 = Math.min(A.hi[v], B.hi[v]);
        if (u1 - u0 < 0.012 || v1 - v0 < 0.012) continue;
        // is any of the shared patch out in the open?
        const pOut = (A.sg > 0 ? Math.max(A.p, B.p) : Math.min(A.p, B.p)) + A.sg * 0.004;
        let open = 0, n = 0;
        for (const fu of [0.093, 0.317, 0.523, 0.709, 0.887]) for (const fv of [0.107, 0.293, 0.531, 0.697, 0.913]) {
          const q = [0, 0, 0]; q[ax] = pOut; q[u] = u0 + (u1 - u0) * fu; q[v] = v0 + (v1 - v0) * fv;
          const wx = q[0] * g.ca + q[2] * g.sa, wz = -q[0] * g.sa + q[2] * g.ca;
          n++; if (!solidAt(wx, q[1], wz, A.b, B.b)) open++;
        }
        if (!open) continue;
        const c = [0, 0, 0]; c[ax] = pOut; c[u] = (u0 + u1) / 2; c[v] = (v0 + v1) / 2;
        const wx = c[0] * g.ca + c[2] * g.sa, wz = -c[0] * g.sa + c[2] * g.ca;
        found.push({ gap: list[j].p - list[i].p, ax, sg: A.sg, du: u1 - u0, dv: v1 - v0, area: (u1 - u0) * (v1 - v0) * (open / n), x: wx, y: c[1], z: wz, A: A.b, B: B.b });
      }
    }
  }
  const GRAIN = new Set(['planks', 'planksDark', 'woodFloor', 'woodDark', 'shutter']);
  const sameTex = (f) => { if (f.A.m !== f.B.m) return false; if (f.ax !== 1 || !GRAIN.has(f.A.m)) return true; let dy = Math.abs(f.A.yaw - f.B.yaw) % Math.PI; if (dy > Math.PI / 2) dy = Math.PI - dy; return dy < 1e-4; };
  const exactAll = found.filter((f) => f.gap < 0.0006), near = found.filter((f) => f.gap >= 0.0006 && !sameTex(f));
  const exact = WORLD_UV ? exactAll.filter((f) => !sameTex(f)) : exactAll;
  if (WORLD_UV) console.log(`(same material, same world-space texture: ${exactAll.length - exact.length} coplanar pairs are invisible and not listed)`);
  const report = (title, list) => {
    console.log(`\n== ${title}: ${list.length} pairs, exposed area ${list.reduce((s, f) => s + f.area, 0).toFixed(2)} m2`);
    const sum = new Map();
    for (const f of list) {
      const h = bldOf(f.x, f.z), mats = [f.A.m + (f.A.deco ? '*' : ''), f.B.m + (f.B.deco ? '*' : '')].sort().join(' / ');
      const k = `${(h ? h.b.kind : '-').padEnd(10)} ${'XYZ'[f.ax]}${f.sg > 0 ? '+' : '-'}  ${mats}`;
      let e = sum.get(k); if (!e) sum.set(k, (e = { n: 0, area: 0, ex: f, h }));
      e.n++; e.area += f.area; if (f.area > e.ex.area) { e.ex = f; e.h = h; }
    }
    for (const [k, e] of [...sum.entries()].sort((p, q) => q[1].area - p[1].area)) {
      const f = e.ex, loc = e.h ? `local(${e.h.lx.toFixed(2)}, ${(f.y - e.h.b.y0).toFixed(2)}, ${e.h.lz.toFixed(2)}) of ${e.h.b.kind}@${e.h.b.x},${e.h.b.z}` : `world(${f.x.toFixed(2)}, ${f.y.toFixed(2)}, ${f.z.toFixed(2)})`;
      console.log(`  ${String(e.n).padStart(4)}x ${e.area.toFixed(3).padStart(8)} m2  ${k}   e.g. ${f.du.toFixed(3)}x${f.dv.toFixed(3)} gap ${(f.gap * 1000).toFixed(1)}mm at ${loc}`);
      if (VERBOSE) console.log(`         A: ${f.A.m} ${f.A.sx.toFixed(2)}x${f.A.sy.toFixed(2)}x${f.A.sz.toFixed(2)} @(${f.A.x.toFixed(2)},${f.A.y.toFixed(2)},${f.A.z.toFixed(2)})   B: ${f.B.m} ${f.B.sx.toFixed(2)}x${f.B.sy.toFixed(2)}x${f.B.sz.toFixed(2)} @(${f.B.x.toFixed(2)},${f.B.y.toFixed(2)},${f.B.z.toFixed(2)})`);
    }
  };
  report('COPLANAR same-facing overlapping faces (z-fight)', exact);
  report('NEAR-coplanar faces (0.6 - 12 mm apart: flicker at distance)', near);
}

// ---------------------------------------------------------------- 2. leaks
if (DO_LEAKS) {
  const SHELL = { house: 0.15, workshop: 0.15, townhouse: 0.17, cabin: 0.12, barn: 0.12, church: 0.25, inn: 0.15, tower: 0.0 };
  // rooms to stand in: [floor heights above y0] per kind
  const FLOORS = { house: [0.2], workshop: [0.2], townhouse: [0.2], cabin: [0.2], barn: [0.2], church: [0.1], inn: [0.1, 3.1], tower: [0.1, 4.1, 8.1, 12.1] };
  const dirs = [], N = 9000, ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) { const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), th = i * ga; dirs.push([Math.cos(th) * r, y, Math.sin(th) * r]); }
  const rayBox = (b, ox, oy, oz, dx, dy, dz) => {      // entry distance into the box from outside, or -1
    toLocal(b, ox, oy, oz, L); dirLocal(b, dx, dy, dz, D);
    let t0 = -Infinity, t1 = Infinity;
    const h = [b.sx / 2, b.sy / 2, b.sz / 2];
    for (let k = 0; k < 3; k++) {
      if (Math.abs(D[k]) < 1e-12) { if (L[k] < -h[k] || L[k] > h[k]) return -1; continue; }
      let a = (-h[k] - L[k]) / D[k], c = (h[k] - L[k]) / D[k]; if (a > c) { const q = a; a = c; c = q; }
      if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 > t1) return -1;
    }
    return t0 > 1e-6 ? t0 : -1;                           // origin inside (or behind): its faces are back faces from here
  };
  const rayTri = (p, ox, oy, oz, dx, dy, dz) => {
    triLocal(p, ox, oy, oz, L); const c = Math.cos(p.yaw), s = Math.sin(p.yaw); D[0] = dx * c - dz * s; D[1] = dy; D[2] = dx * s + dz * c;
    const hw = p.w / 2, inside = (y, z) => y > 0 && y < p.h * (1 - Math.abs(z) / hw);
    if (!TRI_SOLID) {                                     // two one-sided triangles at x = +-t/2
      let best = -1;
      for (const sx of [1, -1]) { if (D[0] * sx >= 0) continue; const t = ((sx * p.t) / 2 - L[0]) / D[0]; if (t > 1e-6 && inside(L[1] + D[1] * t, L[2] + D[2] * t) && (best < 0 || t < best)) best = t; }
      return best;
    }
    // closed prism = intersection of 5 half spaces
    const sl = Math.hypot(p.h, hw), planes = [[1, 0, 0, p.t / 2], [-1, 0, 0, p.t / 2], [0, -1, 0, 0], [0, hw / sl, p.h / sl, (p.h * hw) / sl], [0, hw / sl, -p.h / sl, (p.h * hw) / sl]];
    let t0 = -Infinity, t1 = Infinity;
    for (const [nx, ny, nz, d] of planes) {
      const dn = D[0] * nx + D[1] * ny + D[2] * nz, dist = L[0] * nx + L[1] * ny + L[2] * nz - d;
      if (Math.abs(dn) < 1e-12) { if (dist > 0) return -1; continue; }
      const t = -dist / dn; if (dn < 0) { if (t > t0) t0 = t; } else if (t < t1) t1 = t; if (t0 > t1) return -1;
    }
    return t0 > 1e-6 ? t0 : -1;
  };
  let total = 0;
  const perKind = new Map();
  for (const bd of world.buildings) {
    if (!(bd.kind in SHELL)) continue;
    const c = Math.cos(bd.yaw), s = Math.sin(bd.yaw), hw = bd.w / 2, hd = bd.d / 2, sh = SHELL[bd.kind];
    const W = (lx, lz) => [bd.x + lx * c + lz * s, bd.z - lx * s + lz * c];
    const near = [...boxes, ...tris].filter((o) => { const dx = o.x - bd.x, dz = o.z - bd.z; return Math.hypot(dx, dz) < Math.hypot(hw, hd) + 6; });
    const opens = OPEN.map((o) => {            // openings in this building's frame
      const p0 = o.ax === 'x' ? [o.fr.x(o.a, o.at), o.fr.z(o.a, o.at)] : [o.fr.x(o.at, o.a), o.fr.z(o.at, o.a)], p1 = o.ax === 'x' ? [o.fr.x(o.b, o.at), o.fr.z(o.b, o.at)] : [o.fr.x(o.at, o.b), o.fr.z(o.at, o.b)];
      return { x0: p0[0], z0: p0[1], x1: p1[0], z1: p1[1], y0: o.fr.y0 + o.y0, y1: o.fr.y0 + o.y1, t: o.t };
    }).filter((o) => Math.hypot((o.x0 + o.x1) / 2 - bd.x, (o.z0 + o.z1) / 2 - bd.z) < Math.hypot(hw, hd) + 4);
    const throughOpening = (ox, oy, oz, d) => {
      for (const o of opens) {
        const ex = o.x1 - o.x0, ez = o.z1 - o.z0, len = Math.hypot(ex, ez), nx = -ez / len, nz = ex / len;
        for (const off of [-o.t / 2, 0, o.t / 2]) {        // inside the hole anywhere within the wall's thickness
          const ax0 = o.x0 + nx * off, az0 = o.z0 + nz * off, den = d[0] * ez - d[2] * ex; if (Math.abs(den) < 1e-9) continue;
          const t = ((ax0 - ox) * ez - (az0 - oz) * ex) / den; if (t <= 0) continue;
          const u = ((ax0 - ox) * d[2] - (az0 - oz) * d[0]) / den, y = oy + d[1] * t;
          if (u >= -0.01 && u <= 1.01 && y >= o.y0 - 0.01 && y <= o.y1 + 0.01) return true;
        }
      }
      return false;
    };
    const leaks = [];
    const nx = Math.max(2, Math.round((bd.w - 1.4) / 1.3)), nz = Math.max(2, Math.round((bd.d - 1.4) / 1.3));
    for (const fl of FLOORS[bd.kind]) for (const eye of [0.9, 1.7]) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const lx = -hw + 0.7 + ((bd.w - 1.4) * i) / (nx - 1), lz = -hd + 0.7 + ((bd.d - 1.4) * j) / (nz - 1), [ox, oz] = W(lx, lz), oy = bd.y0 + fl + eye;
      for (const d of dirs) {
        let best = Infinity;
        for (const o of near) { const t = o.tri ? rayTri(o, ox, oy, oz, d[0], d[1], d[2]) : rayBox(o, ox, oy, oz, d[0], d[1], d[2]); if (t > 0 && t < best) best = t; }
        let out;
        if (best === Infinity) out = true;
        else { const hx = ox + d[0] * best - bd.x, hz = oz + d[2] * best - bd.z, hlx = hx * c - hz * s, hlz = hx * s + hz * c; out = Math.abs(hlx) > hw + sh + 0.03 || Math.abs(hlz) > hd + sh + 0.03; }
        if (!out || throughOpening(ox, oy, oz, d)) continue;
        // where the ray leaves the shell box
        let te = Infinity; const ldx = d[0] * c - d[2] * s, ldz = d[0] * s + d[2] * c;
        if (Math.abs(ldx) > 1e-9) te = Math.min(te, ((ldx > 0 ? hw + sh : -hw - sh) - lx) / ldx);
        if (Math.abs(ldz) > 1e-9) te = Math.min(te, ((ldz > 0 ? hd + sh : -hd - sh) - lz) / ldz);
        if (d[1] < -1e-9) te = Math.min(te, (bd.y0 - 0.2 - oy) / d[1]);
        if (te === Infinity || te > 60) te = 60;
        leaks.push({ lx: lx + ldx * te, y: oy + d[1] * te - bd.y0, lz: lz + ldz * te, fl });
      }
    }
    total += leaks.length;
    const e = perKind.get(bd.kind) || { n: 0, b: 0 }; e.n += leaks.length; e.b++; perKind.set(bd.kind, e);
    if (!leaks.length) continue;
    // cluster exit points on a coarse grid
    const cl = new Map();
    for (const l of leaks) {
      const side = Math.abs(Math.abs(l.lx) - hw - sh) < 0.02 ? (l.lx > 0 ? 'x+' : 'x-') : Math.abs(Math.abs(l.lz) - hd - sh) < 0.02 ? (l.lz > 0 ? 'z+' : 'z-') : l.y < 0 ? 'floor' : 'up';
      const k = side + ' y' + (Math.round(l.y * 2) / 2).toFixed(1);
      const q = cl.get(k) || { n: 0, lx0: 1e9, lx1: -1e9, lz0: 1e9, lz1: -1e9, y0: 1e9, y1: -1e9 }; q.n++; q.lx0 = Math.min(q.lx0, l.lx); q.lx1 = Math.max(q.lx1, l.lx); q.lz0 = Math.min(q.lz0, l.lz); q.lz1 = Math.max(q.lz1, l.lz); q.y0 = Math.min(q.y0, l.y); q.y1 = Math.max(q.y1, l.y); cl.set(k, q);
    }
    console.log(`\n-- ${bd.kind} @ ${bd.x},${bd.z} (w ${bd.w} d ${bd.d}): ${leaks.length} leak rays`);
    for (const [k, q] of [...cl.entries()].sort((p, r) => r[1].n - p[1].n).slice(0, VERBOSE ? 40 : 8)) console.log(`     ${String(q.n).padStart(6)}  ${k.padEnd(12)} lx ${q.lx0.toFixed(2)}..${q.lx1.toFixed(2)}  lz ${q.lz0.toFixed(2)}..${q.lz1.toFixed(2)}  y ${q.y0.toFixed(2)}..${q.y1.toFixed(2)}`);
  }
  console.log(`\n== LEAKS: ${total} rays escape without crossing a designed opening`);
  for (const [k, e] of perKind) console.log(`   ${k.padEnd(10)} ${e.b} buildings, ${e.n} rays`);
}
