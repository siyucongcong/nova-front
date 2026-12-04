// Leaf sprays for the trees: scanned single leaves (Poly Haven `island_tree_02`, CC0) arranged on twigs, four different
// sprays in a 2 x 2 grid.
//
//   node tools/assets/build-foliage.mjs <dir with the Poly Haven downloads> [out dir]
//
// → client/assets/tex/foliage_d.webp  colour, opaque: the gaps are filled with leaf colour so mip-maps do not darken the edges
//                      foliage_a.webp  coverage (used as the material's alphaMap)
//                      foliage_n.webp  normals; every leaf is tilted a little differently so the spray glitters in the sun
// Needs `npm i sharp` somewhere node can find it. Each spray grows from the bottom centre of its cell towards the top.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const SRC = process.argv[2], OUT = process.argv[3] || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../client/assets/tex');
const S = 2048, CELL = 512, W = CELL * 2;
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const raw = (f, grey) => { const im = sharp(path.join(SRC, f)).resize(S, S); return (grey ? im.extractChannel(0) : im.removeAlpha()).raw().toBuffer(); };
const D = await raw('island_tree_02_leaves_diff_2k.jpg'), A = await raw('island_tree_02_leaves_alpha_2k.png', true), N = await raw('island_tree_02_leaves_nor_gl_2k.jpg');

// ---- cut the leaves out of the scan: connected regions of the coverage map
const G = 256, K = S / G, seen = new Uint8Array(G * G), boxes = [];
const solid = (x, y) => A[(y * K + K / 2) * S + x * K + K / 2] > 110;
for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
  if (seen[y * G + x] || !solid(x, y)) continue;
  const q = [[x, y]]; seen[y * G + x] = 1; let x0 = x, x1 = x, y0 = y, y1 = y, n = 0;
  while (q.length) { const [cx, cy] = q.pop(); n++; x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = cx + dx, ny = cy + dy; if (nx >= 0 && ny >= 0 && nx < G && ny < G && !seen[ny * G + nx] && solid(nx, ny)) { seen[ny * G + nx] = 1; q.push([nx, ny]); } } }
  if (n > 150) boxes.push({ left: Math.max(0, x0 * K - K), top: Math.max(0, y0 * K - K), width: Math.min(S, (x1 + 2) * K) - Math.max(0, x0 * K - K), height: Math.min(S, (y1 + 2) * K) - Math.max(0, y0 * K - K) });
}
const rgba = (rgb) => { const o = Buffer.alloc(S * S * 4); for (let i = 0; i < S * S; i++) { o[i * 4] = rgb[i * 3]; o[i * 4 + 1] = rgb[i * 3 + 1]; o[i * 4 + 2] = rgb[i * 3 + 2]; o[i * 4 + 3] = A[i]; } return o; };
const DA = rgba(D), NA = rgba(N), SH = 176, sprites = [];
for (const b of boxes) {
  const cut = (buf) => sharp(buf, { raw: { width: S, height: S, channels: 4 } }).extract(b).resize({ height: SH }).raw().toBuffer({ resolveWithObject: true });
  const c = await cut(DA), n = await cut(NA);
  sprites.push({ w: c.info.width, h: c.info.height, c: c.data, n: n.data });
}
console.log('leaves cut from the scan:', sprites.length);

// ---- the sheet, in floats, y up
const col = new Float32Array(W * W * 3), nor = new Float32Array(W * W * 3), cov = new Float32Array(W * W);
for (let i = 0; i < W * W; i++) nor[i * 3 + 2] = 1;
const put = (x, y, a, r, g, b, nx, ny, nz) => { const i = (W - 1 - y) * W + x, k = 1 - a; col[i * 3] = col[i * 3] * k + r * a; col[i * 3 + 1] = col[i * 3 + 1] * k + g * a; col[i * 3 + 2] = col[i * 3 + 2] * k + b * a; nor[i * 3] = nor[i * 3] * k + nx * a; nor[i * 3 + 1] = nor[i * 3 + 1] * k + ny * a; nor[i * 3 + 2] = nor[i * 3 + 2] * k + nz * a; cov[i] += a * (1 - cov[i]); };
const shade = (x, y, a) => { const i = (W - 1 - y) * W + x; if (cov[i] > 0.05) { col[i * 3] *= 1 - a; col[i * 3 + 1] *= 1 - a; col[i * 3 + 2] *= 1 - a; } };

function spray(ox, oy, seed) {
  const r = rng(seed), M = 5, inside = (x, y) => x >= ox + M && x < ox + CELL - M && y >= oy + M && y < oy + CELL - M;
  // twig: a tapering line with a rounded section
  const twig = (pts, w0, w1) => {
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, ay] = pts[s], [bx, by] = pts[s + 1], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      const wa = w0 + ((w1 - w0) * s) / (pts.length - 1), wb = w0 + ((w1 - w0) * (s + 1)) / (pts.length - 1), R = Math.max(wa, wb) + 2;
      for (let y = Math.floor(Math.min(ay, by) - R); y <= Math.max(ay, by) + R; y++) for (let x = Math.floor(Math.min(ax, bx) - R); x <= Math.max(ax, bx) + R; x++) {
        if (!inside(x, y)) continue;
        const t = Math.min(1, Math.max(0, ((x - ax) * ux + (y - ay) * uy) / L)), px = ax + dx * t, py = ay + dy * t, wd = (wa + (wb - wa) * t) / 2, off = (x - px) * -uy + (y - py) * ux, dist = Math.hypot(x - px, y - py), a = Math.min(1, Math.max(0, wd - dist + 0.7));
        if (a <= 0) continue;
        const k = Math.max(-1, Math.min(1, off / wd)), lit = 0.8 + 0.25 * Math.sqrt(1 - k * k);
        put(x, y, a, 0.3 * lit, 0.25 * lit, 0.17 * lit, -uy * k * 0.8, ux * k * 0.8, Math.sqrt(1 - 0.64 * k * k));
      }
    }
  };
  // leaf: base point, direction (radians from straight up, clockwise), length in pixels
  const leaf = (bx, by, ang, len) => {
    const sp = sprites[(r() * sprites.length) | 0], dx = Math.sin(ang), dy = Math.cos(ang), wid = (len * sp.w) / sp.h, flip = r() < 0.5 ? -1 : 1, R = len + 4;
    const br = 0.8 + r() * 0.34, warm = (r() - 0.5) * 0.16, tx = (r() - 0.5) * 0.7, ty = (r() - 0.5) * 0.7, ca = Math.cos(-ang), sa = Math.sin(-ang), pass = [];
    for (let y = Math.floor(by - R); y <= by + R; y++) for (let x = Math.floor(bx - R); x <= bx + R; x++) {
      if (!inside(x, y)) continue;
      const along = (x - bx) * dx + (y - by) * dy, across = (x - bx) * dy - (y - by) * dx, v = along / len, u = across / wid;
      if (v < 0 || v > 1 || u < -0.5 || u > 0.5) continue;
      const fx = (0.5 + flip * u) * (sp.w - 1), fy = (1 - v) * (sp.h - 1), ix = Math.min(sp.w - 2, fx | 0), iy = Math.min(sp.h - 2, fy | 0), qx = fx - ix, qy = fy - iy;
      const S4 = (buf, c) => { const i = (iy * sp.w + ix) * 4 + c; return (buf[i] * (1 - qx) + buf[i + 4] * qx) * (1 - qy) + (buf[i + sp.w * 4] * (1 - qx) + buf[i + sp.w * 4 + 4] * qx) * qy; };
      const a = S4(sp.c, 3) / 255; if (a < 0.02) continue;
      let nx = (S4(sp.n, 0) / 255) * 2 - 1, ny = (S4(sp.n, 1) / 255) * 2 - 1; nx *= flip;
      const rx = nx * ca - ny * sa + tx, ry = nx * sa + ny * ca + ty, l = Math.hypot(rx, ry, 0.75);
      pass.push([x, y, a, (S4(sp.c, 0) / 255) * br * (0.7 + warm), (S4(sp.c, 1) / 255) * br * 0.96, (S4(sp.c, 2) / 255) * br * (0.5 - warm), rx / l, ry / l, 0.75 / l]);
    }
    for (const p of pass) { const sx = p[0] + 3, sy = p[1] - 4; if (inside(sx, sy)) shade(sx, sy, p[2] * 0.3); }    // each leaf shades what is under it
    for (const p of pass) put(...p);
  };
  // the spray: a leader with side shoots, leaves alternating along every shoot and one at each tip
  const fits = (x, y, a, l) => inside(x + Math.sin(a) * l - 6, y + Math.cos(a) * l) && inside(x + Math.sin(a) * l + 6, y + Math.cos(a) * l + 4);
  const cx = ox + CELL / 2, bend = (r() - 0.5) * 70, lead = [], H = 372 + r() * 26, jobs = [];
  for (let k = 0; k <= 12; k++) { const t = k / 12; lead.push([cx + bend * t * t + Math.sin(t * 3 + seed) * 7, oy + 6 + H * t]); }
  const shoots = [[lead, 7, 2.6, 0.28]];
  let side = r() < 0.5 ? -1 : 1;
  for (let i = 0; i < 7; i++) {
    const t = 0.1 + i * 0.118 + r() * 0.04, k = Math.min(11, (t * 12) | 0), [px, py] = lead[k], a0 = side * (0.74 + r() * 0.36), len = (176 - t * 112) * (0.86 + r() * 0.26), pts = [];
    for (let j = 0; j <= 6; j++) { const u = j / 6, a = a0 * (1 - u * 0.32); pts.push([px + Math.sin(a) * len * u, py + Math.cos(a) * len * u]); }
    shoots.push([pts, 3.6, 1.8, 0.08]); side = -side;
  }
  for (const [pts, w0, w1, from] of shoots) {
    twig(pts, w0, w1);
    let L = 0; const seg = []; for (let s = 0; s < pts.length - 1; s++) { const l = Math.hypot(pts[s + 1][0] - pts[s][0], pts[s + 1][1] - pts[s][1]); seg.push([L, l, s]); L += l; }
    const at = (d) => { const e = seg.find(([a, l]) => d <= a + l) || seg[seg.length - 1], u = Math.min(1, (d - e[0]) / e[1]), [ax, ay] = pts[e[2]], [bx, by] = pts[e[2] + 1]; return [ax + (bx - ax) * u, ay + (by - ay) * u, Math.atan2(bx - ax, by - ay)]; };
    let sd = r() < 0.5 ? -1 : 1;
    for (let d = Math.max(18, L * from); d < L - 12; d += 21 + r() * 8) { const [x, y, a] = at(d), tip = d / L; const la = a + sd * (0.62 + r() * 0.46) * (1 - tip * 0.45), ll = (64 + r() * 26) * (1 - tip * 0.18); if (fits(x, y, la, ll)) jobs.push([x, y, la, ll]); sd = -sd; }
    const [x, y, a] = at(L); jobs.push([x, y, a + (r() - 0.5) * 0.3, 70 + r() * 16]);
  }
  for (let i = jobs.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [jobs[i], jobs[j]] = [jobs[j], jobs[i]]; }
  for (const j of jobs) leaf(...j);
  return jobs.length;
}
let leaves = 0; for (let i = 0; i < 4; i++) leaves += spray((i % 2) * CELL, ((i / 2) | 0) * CELL, 41 + i * 97);

// ---- fill the gaps with the colour of the nearest leaf (a few pixels out), the rest with the mean leaf colour
let mr = 0, mg = 0, mb = 0, mw = 0; for (let i = 0; i < W * W; i++) if (cov[i] > 0.5) { mr += col[i * 3]; mg += col[i * 3 + 1]; mb += col[i * 3 + 2]; mw++; }
mr /= mw; mg /= mw; mb /= mw;
const done = new Uint8Array(W * W); for (let i = 0; i < W * W; i++) if (cov[i] > 0.6) done[i] = 1; else if (cov[i] > 0.02) { const k = 1 / Math.max(cov[i], 0.02); col[i * 3] *= k; col[i * 3 + 1] *= k; col[i * 3 + 2] *= k; nor[i * 3] *= 1; done[i] = cov[i] > 0.3 ? 1 : 0; }
for (let pass = 0; pass < 12; pass++) {
  const add = [];
  for (let y = 1; y < W - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (done[i]) continue; let r = 0, g = 0, b = 0, n = 0; for (const j of [i - 1, i + 1, i - W, i + W]) if (done[j]) { r += col[j * 3]; g += col[j * 3 + 1]; b += col[j * 3 + 2]; n++; } if (n) add.push([i, r / n, g / n, b / n]); }
  for (const [i, r, g, b] of add) { col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b; done[i] = 1; }
}
for (let i = 0; i < W * W; i++) if (!done[i]) { col[i * 3] = mr; col[i * 3 + 1] = mg; col[i * 3 + 2] = mb; }

const d8 = Buffer.alloc(W * W * 3), n8 = Buffer.alloc(W * W * 3), a8 = Buffer.alloc(W * W), b8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
for (let i = 0; i < W * W; i++) {
  d8[i * 3] = b8(col[i * 3]); d8[i * 3 + 1] = b8(col[i * 3 + 1]); d8[i * 3 + 2] = b8(col[i * 3 + 2]); a8[i] = b8(cov[i]);
  const x = nor[i * 3], y = nor[i * 3 + 1], z = nor[i * 3 + 2], l = Math.hypot(x, y, z) || 1; n8[i * 3] = b8((x / l) * 0.5 + 0.5); n8[i * 3 + 1] = b8((y / l) * 0.5 + 0.5); n8[i * 3 + 2] = b8((z / l) * 0.5 + 0.5);
}
await sharp(d8, { raw: { width: W, height: W, channels: 3 } }).webp({ quality: 88 }).toFile(path.join(OUT, 'foliage_d.webp'));
await sharp(n8, { raw: { width: W, height: W, channels: 3 } }).webp({ quality: 88 }).toFile(path.join(OUT, 'foliage_n.webp'));
await sharp(a8, { raw: { width: W, height: W, channels: 1 } }).webp({ lossless: true }).toFile(path.join(OUT, 'foliage_a.webp'));
console.log('foliage: 4 sprays,', leaves, 'leaves, mean colour', [mr, mg, mb].map((v) => v.toFixed(2)).join(' '));
