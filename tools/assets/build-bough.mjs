// A spruce bough for the pines' branch cards: scanned sprigs (Poly Haven `fir_tree_01`, CC0) set along a stem that runs
// from the left edge (at the trunk) to the tip at the right, 1024 x 512.
//
//   node tools/assets/build-bough.mjs <dir with the Poly Haven downloads> [out dir]
//
// → client/assets/tex/bough_d.webp  colour, opaque: the gaps are filled with needle colour so mip-maps do not darken the edges
//                      bough_a.webp  coverage (used as the material's alphaMap)
//                      bough_n.webp  normals; every sprig is tilted a little differently
// Needs `npm i sharp` somewhere node can find it.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const SRC = process.argv[2], OUT = process.argv[3] || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../client/assets/tex');
const S = 2048, W = 1024, H = 512;
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const raw = (f, grey) => { const im = sharp(path.join(SRC, f)).resize(S, S); return (grey ? im.extractChannel(0) : im.removeAlpha()).raw().toBuffer(); };
const D = await raw('fir_tree_01_twig_diff_2k.jpg'), A = await raw('fir_tree_01_twig_alpha_2k.png', true), N = await raw('fir_tree_01_twig_nor_gl_2k.jpg');

// ---- cut the sprigs out of the scan: connected regions of the coverage map, away from the bark strip and the bare sticks
const G = 256, K = S / G, seen = new Uint8Array(G * G), boxes = [];
const solid = (x, y) => x * K > 330 && y * K < 1680 && A[(y * K + K / 2) * S + x * K + K / 2] > 90;
for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
  if (seen[y * G + x] || !solid(x, y)) continue;
  const q = [[x, y]]; seen[y * G + x] = 1; let x0 = x, x1 = x, y0 = y, y1 = y, n = 0;
  while (q.length) { const [cx, cy] = q.pop(); n++; x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) { const nx = cx + dx, ny = cy + dy; if (nx >= 0 && ny >= 0 && nx < G && ny < G && !seen[ny * G + nx] && solid(nx, ny)) { seen[ny * G + nx] = 1; q.push([nx, ny]); } } }
  if (n > 60 && y1 - y0 > 14) boxes.push({ left: Math.max(0, x0 * K - K), top: Math.max(0, y0 * K - K), width: Math.min(S, (x1 + 2) * K) - Math.max(0, x0 * K - K), height: Math.min(S, (y1 + 2) * K) - Math.max(0, y0 * K - K), n });
}
const rgba = (rgb) => { const o = Buffer.alloc(S * S * 4); for (let i = 0; i < S * S; i++) { o[i * 4] = rgb[i * 3]; o[i * 4 + 1] = rgb[i * 3 + 1]; o[i * 4 + 2] = rgb[i * 3 + 2]; o[i * 4 + 3] = A[i]; } return o; };
const DA = rgba(D), NA = rgba(N), SH = 256, sprites = [];
for (const b of boxes) {
  const cut = (buf) => sharp(buf, { raw: { width: S, height: S, channels: 4 } }).extract({ left: b.left, top: b.top, width: b.width, height: b.height }).resize({ height: SH }).raw().toBuffer({ resolveWithObject: true });
  const c = await cut(DA), n = await cut(NA);
  // where the stem leaves the bottom edge: the sprig is planted there
  let sx = 0, sw = 0; for (let y = c.info.height - 6; y < c.info.height; y++) for (let x = 0; x < c.info.width; x++) { const a = c.data[(y * c.info.width + x) * 4 + 3]; sx += x * a; sw += a; }
  // keep the green ones: the scan also holds bare sticks and a strip of bark
  let gr = 0, gg = 0, gw = 0; for (let i = 0; i < c.info.width * c.info.height; i++) { const a = c.data[i * 4 + 3]; if (a > 128) { gr += c.data[i * 4]; gg += c.data[i * 4 + 1]; gw++; } }
  if (gg > gr * 1.06 && c.info.width > c.info.height * 0.6 && gw > c.info.width * c.info.height * 0.08) sprites.push({ w: c.info.width, h: c.info.height, c: c.data, n: n.data, foot: sw ? sx / sw / (c.info.width - 1) : 0.5 });
  else console.log('  skipped a region', c.info.width + 'x' + c.info.height, 'green/red', (gg / Math.max(1, gr)).toFixed(2), 'cover', (gw / (c.info.width * c.info.height)).toFixed(2));
}
console.log('sprigs cut from the scan:', sprites.length, sprites.map((s) => `${s.w}x${s.h}`).join(' '));

// ---- the sheet, in floats, y up
const col = new Float32Array(W * H * 3), nor = new Float32Array(W * H * 3), cov = new Float32Array(W * H), r = rng(7);
for (let i = 0; i < W * H; i++) nor[i * 3 + 2] = 1;
const inside = (x, y) => x >= 3 && x < W - 3 && y >= 3 && y < H - 3;
const put = (x, y, a, cr, cg, cb, nx, ny, nz) => { const i = (H - 1 - y) * W + x, k = 1 - a; col[i * 3] = col[i * 3] * k + cr * a; col[i * 3 + 1] = col[i * 3 + 1] * k + cg * a; col[i * 3 + 2] = col[i * 3 + 2] * k + cb * a; nor[i * 3] = nor[i * 3] * k + nx * a; nor[i * 3 + 1] = nor[i * 3 + 1] * k + ny * a; nor[i * 3 + 2] = nor[i * 3 + 2] * k + nz * a; cov[i] += a * (1 - cov[i]); };
const shade = (x, y, a) => { const i = (H - 1 - y) * W + x; if (cov[i] > 0.05) { col[i * 3] *= 1 - a; col[i * 3 + 1] *= 1 - a; col[i * 3 + 2] *= 1 - a; } };
// a sprig planted at (bx, by), pointing `ang` radians clockwise from straight up, len pixels long
function sprig(bx, by, ang, len) {
  const sp = sprites[(r() * sprites.length) | 0], dx = Math.sin(ang), dy = Math.cos(ang), wid = (len * sp.w) / sp.h, flip = r() < 0.5 ? -1 : 1, R = len + 4, foot = flip > 0 ? sp.foot : 1 - sp.foot;
  const br = 0.78 + r() * 0.34, warm = (r() - 0.5) * 0.1, tx = (r() - 0.5) * 0.6, ty = (r() - 0.5) * 0.6, ca = Math.cos(-ang), sa = Math.sin(-ang), pass = [];
  for (let y = Math.floor(by - R); y <= by + R; y++) for (let x = Math.floor(bx - R); x <= bx + R; x++) {
    if (!inside(x, y)) continue;
    const along = (x - bx) * dx + (y - by) * dy, across = (x - bx) * dy - (y - by) * dx, v = along / len, u = across / wid + foot;
    if (v < 0 || v > 1 || u < 0 || u > 1) continue;
    const fx = (flip > 0 ? u : 1 - u) * (sp.w - 1), fy = (1 - v) * (sp.h - 1), ix = Math.min(sp.w - 2, fx | 0), iy = Math.min(sp.h - 2, fy | 0), qx = fx - ix, qy = fy - iy;
    const S4 = (buf, c) => { const i = (iy * sp.w + ix) * 4 + c; return (buf[i] * (1 - qx) + buf[i + 4] * qx) * (1 - qy) + (buf[i + sp.w * 4] * (1 - qx) + buf[i + sp.w * 4 + 4] * qx) * qy; };
    const a = S4(sp.c, 3) / 255; if (a < 0.02) continue;
    let nx = (S4(sp.n, 0) / 255) * 2 - 1, ny = (S4(sp.n, 1) / 255) * 2 - 1; nx *= flip;
    const rx = nx * ca - ny * sa + tx, ry = nx * sa + ny * ca + ty, l = Math.hypot(rx, ry, 0.75);
    pass.push([x, y, a, (S4(sp.c, 0) / 255) * br * (0.6 + warm), (S4(sp.c, 1) / 255) * br * 0.9, (S4(sp.c, 2) / 255) * br * (0.62 - warm), rx / l, ry / l, 0.75 / l]);      // spruce green: cooler and darker than the scan
  }
  for (const p of pass) { const sx = p[0] + 2, sy = p[1] - 3; if (inside(sx, sy)) shade(sx, sy, p[2] * 0.25); }
  for (const p of pass) put(...p);
}
// the stem, then sprigs from the trunk end outwards: long ones standing well off the stem, shorter ones lying forward between them
const Y0 = H / 2, stemY = (x) => Y0 + Math.sin(x / 190) * 7, jobs = [];
for (let x = 4; x < W - 30; x++) { const y = stemY(x), wd = 4.2 - (x / W) * 2.6; for (let d = -Math.ceil(wd); d <= Math.ceil(wd); d++) { const a = Math.min(1, Math.max(0, wd - Math.abs(d) + 0.6)), k = d / (wd + 1), lit = 0.75 + 0.3 * Math.sqrt(Math.max(0, 1 - k * k)); if (a > 0 && inside(x, Math.round(y + d))) put(x, Math.round(y + d), a, 0.27 * lit, 0.21 * lit, 0.14 * lit, 0, k * 0.8, Math.sqrt(1 - 0.64 * k * k)); } }
let side = 1;
for (let x = 26; x < W - 110; x += 23 + r() * 9) {
  const t = x / W, len = Math.min(232, (250 - 150 * t) * (0.85 + r() * 0.3)) * Math.min(1, 0.55 + t * 3);
  jobs.push([x, stemY(x), Math.PI / 2 - side * (0.95 + r() * 0.3) * (1 - t * 0.25), len]);
  jobs.push([x + 14, stemY(x + 14), Math.PI / 2 + side * (0.45 + r() * 0.25), len * 0.62]);
  side = -side;
}
jobs.push([W - 150, stemY(W - 150), Math.PI / 2 + (r() - 0.5) * 0.15, 140], [W - 120, stemY(W - 120), Math.PI / 2 - 0.5, 100], [W - 120, stemY(W - 120), Math.PI / 2 + 0.5, 100]);
for (let i = jobs.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [jobs[i], jobs[j]] = [jobs[j], jobs[i]]; }
for (const j of jobs) sprig(...j);

// ---- fill the gaps with the colour of the nearest needles (a few pixels out), the rest with the mean colour
let mr = 0, mg = 0, mb = 0, mw = 0; for (let i = 0; i < W * H; i++) if (cov[i] > 0.5) { mr += col[i * 3]; mg += col[i * 3 + 1]; mb += col[i * 3 + 2]; mw++; }
mr /= mw; mg /= mw; mb /= mw;
const done = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) if (cov[i] > 0.6) done[i] = 1; else if (cov[i] > 0.02) { const k = 1 / Math.max(cov[i], 0.02); col[i * 3] *= k; col[i * 3 + 1] *= k; col[i * 3 + 2] *= k; done[i] = cov[i] > 0.3 ? 1 : 0; }
for (let pass = 0; pass < 12; pass++) {
  const add = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (done[i]) continue; let cr = 0, cg = 0, cb = 0, n = 0; for (const j of [i - 1, i + 1, i - W, i + W]) if (done[j]) { cr += col[j * 3]; cg += col[j * 3 + 1]; cb += col[j * 3 + 2]; n++; } if (n) add.push([i, cr / n, cg / n, cb / n]); }
  for (const [i, cr, cg, cb] of add) { col[i * 3] = cr; col[i * 3 + 1] = cg; col[i * 3 + 2] = cb; done[i] = 1; }
}
for (let i = 0; i < W * H; i++) if (!done[i]) { col[i * 3] = mr; col[i * 3 + 1] = mg; col[i * 3 + 2] = mb; }

const d8 = Buffer.alloc(W * H * 3), n8 = Buffer.alloc(W * H * 3), a8 = Buffer.alloc(W * H), b8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
let covSum = 0;
for (let i = 0; i < W * H; i++) {
  d8[i * 3] = b8(col[i * 3]); d8[i * 3 + 1] = b8(col[i * 3 + 1]); d8[i * 3 + 2] = b8(col[i * 3 + 2]); a8[i] = b8(cov[i]); covSum += cov[i];
  const x = nor[i * 3], y = nor[i * 3 + 1], z = nor[i * 3 + 2], l = Math.hypot(x, y, z) || 1; n8[i * 3] = b8((x / l) * 0.5 + 0.5); n8[i * 3 + 1] = b8((y / l) * 0.5 + 0.5); n8[i * 3 + 2] = b8((z / l) * 0.5 + 0.5);
}
await sharp(d8, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 88 }).toFile(path.join(OUT, 'bough_d.webp'));
await sharp(n8, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 88 }).toFile(path.join(OUT, 'bough_n.webp'));
await sharp(a8, { raw: { width: W, height: H, channels: 1 } }).webp({ lossless: true }).toFile(path.join(OUT, 'bough_a.webp'));
console.log('bough:', jobs.length, 'sprigs, coverage', (covSum / (W * H)).toFixed(2), 'mean colour', [mr, mg, mb].map((v) => v.toFixed(2)).join(' '));
