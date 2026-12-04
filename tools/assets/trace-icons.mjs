// Slices a 3x3 sheet of white-on-black glyphs and traces each cell to an SVG path in a 48x48 box.
// usage: node trace-icons.mjs sheet.png name1,name2,...,name9 out.json
import sharp from 'sharp'; import { createRequire } from 'node:module'; import fs from 'node:fs';
const potrace = createRequire(import.meta.url)('potrace');
const [sheet, namesArg, outFile] = process.argv.slice(2), names = namesArg.split(',');
const img = sharp(sheet).greyscale(), meta = await img.metadata(), N = meta.width, { data } = await img.raw().toBuffer({ resolveWithObject: true });
// find the grid: columns / rows that are entirely black separate the cells
const colSum = new Float64Array(N), rowSum = new Float64Array(N);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (data[y * N + x] > 128) { colSum[x]++; rowSum[y]++; }
const bands = (sum) => { const out = []; let s = -1; for (let i = 0; i <= N; i++) { const on = i < N && sum[i] > 0; if (on && s < 0) s = i; if (!on && s >= 0) { out.push([s, i - 1]); s = -1; } } // merge bands closer than 4% of the sheet into one, then keep the 3 widest groups
  const merged = []; for (const b of out) { const l = merged[merged.length - 1]; if (l && b[0] - l[1] < N * 0.035) l[1] = b[1]; else merged.push([...b]); } return merged; };
let cols = bands(colSum), rows = bands(rowSum);
if (cols.length !== 3 || rows.length !== 3) { console.log('grid not 3x3 by gaps:', cols, rows, '-> falling back to equal cells'); cols = rows = [0, 1, 2].map((i) => [Math.round((i * N) / 3), Math.round(((i + 1) * N) / 3) - 1]); }
const result = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : {};
for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
  const name = names[r * 3 + c]; if (!name || name === '-') continue;
  // tight bbox of the glyph inside its cell
  let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
  for (let y = rows[r][0]; y <= rows[r][1]; y++) for (let x = cols[c][0]; x <= cols[c][1]; x++) if (data[y * N + x] > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, side = Math.max(w, h), S = 384, pad = Math.round(S * 0.07);
  const k = (S - 2 * pad) / side, tw = Math.max(1, Math.round(w * k)), th = Math.max(1, Math.round(h * k));
  // explicit two-step: sharp applies its operations in a fixed internal order, so build the canvas by hand
  const g = await sharp(sheet).greyscale().extract({ left: x0, top: y0, width: w, height: h }).resize(tw, th, { kernel: 'lanczos3' }).raw().toBuffer();
  const canvas = Buffer.alloc(S * S, 255), ox = Math.floor((S - tw) / 2), oy = Math.floor((S - th) / 2);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) canvas[(oy + y) * S + ox + x] = 255 - g[y * tw + x];
  const cell = await sharp(canvas, { raw: { width: S, height: S, channels: 1 } }).blur(1.6).png().toBuffer();
  const svg = await new Promise((res, rej) => potrace.trace(cell, { threshold: 128, turdSize: 12, optTolerance: +(process.env.OPT || 1.2), alphaMax: +(process.env.ALPHA || 1.0) }, (e, s) => (e ? rej(e) : res(s))));
  const P = +(process.env.PREC || 10); let d = svg.match(/ d="([^"]+)"/)[1];
  // rescale path numbers from S to 48 with one decimal
  d = d.replace(/-?\d+(\.\d+)?/g, (m) => String(Math.round((parseFloat(m) * 48) / S * P) / P)).replace(/\s+/g, ' ').replace(/ ?([A-Za-z]) ?/g, '$1').replace(/,/g, ' ');
  result[name] = d;
  console.log(name.padEnd(10), 'bbox', w + 'x' + h, 'path', d.length, 'chars');
}
fs.writeFileSync(outFile, JSON.stringify(result, null, 1));
