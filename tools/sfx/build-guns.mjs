// Builds the gunshot files in client/assets/sfx/ from real recordings.
//
//   node tools/sfx/build-guns.mjs ["download/firearm-sfx/Prepared SFX Library"] [client/assets/sfx]
//
// Source: "The Free Firearm Sound Library" (prepared set) by Ben Jaszczak, Brian Nelson, Kevin Heras and Matthew Nanney,
// CC0, https://opengameart.org/content/the-free-firearm-sound-library . Needs ffmpeg on the PATH (decode + FLAC encode).
//
// The recordings were made in an open field and are very dry: 30 dB down within a tenth of a second. Each game shot is
// one real shot (its crack and body untouched) with what a battlefield between buildings adds laid under it: a low
// punch, a few slap echoes off walls (made from the shot itself) and a rolling tail. "near" files are stereo and are
// what the shooter and anyone close hears; "far" files are mono, cut from the microphones that stood down-range, where
// the bullet's crack arrives before the thump of the muzzle.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { SR, N, rng, bq, shape, xd, glide, tone, sat, gain, peak, mix, fade, copy, tail, modal, noise, norm } from '../../client/js/sfx/dsp.js';

const SRC = process.argv[2] || 'download/firearm-sfx/Prepared SFX Library', OUT = process.argv[3] || 'client/assets/sfx';
fs.mkdirSync(OUT, { recursive: true });

const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path.join(SRC, file), '-f', 'f32le', '-ac', '2', '-ar', String(SR), '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${r.stderr}`);
  const a = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.byteLength >> 2), n = a.length >> 1, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = a[2 * i]; R[i] = a[2 * i + 1]; }
  const s = { L, R }; cache.set(file, s); return s;
}
/** first sample of the shot that starts near t seconds */
function onset(s, t) {
  const a = Math.max(0, N(t - 0.06)), b = Math.min(s.L.length, N(t + 0.12));
  let pk = 0; for (let i = a; i < b; i++) pk = Math.max(pk, Math.abs(s.L[i]), Math.abs(s.R[i]));
  for (let i = a; i < b; i++) if (Math.abs(s.L[i]) > pk * 0.06 || Math.abs(s.R[i]) > pk * 0.06) return i;
  return N(t);
}
/** the two microphones stood at different distances: by how many samples the left channel is later than the right */
function lagOf(s, at) {
  const a = Math.max(400, at - 100), n = N(0.03); let best = 0, top = -Infinity;
  for (let lag = -360; lag <= 360; lag++) { let c = 0; for (let i = 0; i < n; i++) c += s.L[a + i + lag] * s.R[a + i]; if (c > top) { top = c; best = lag; } }
  return best;
}
/** cut len seconds starting 1.5 ms before the shot, replayed at `rate` (below 1: lower and longer) */
function cut(ch, at, len, rate) {
  const n = N(len), y = new Float32Array(n), o = at - 72;
  for (let i = 0; i < n; i++) {
    const p = o + i * rate, k = Math.floor(p), f = p - k, a = ch[k - 1] || 0, b = ch[k] || 0, c = ch[k + 1] || 0, d = ch[k + 2] || 0;
    y[i] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  }
  return y;
}
function writeFlac(name, chans) {
  const n = chans[0].length, pcm = Buffer.alloc(n * chans.length * 2);
  for (let i = 0; i < n; i++) for (let c = 0; c < chans.length; c++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(chans[c][i] * 32767))), (i * chans.length + c) * 2);
  const file = path.join(OUT, name + '.flac');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', String(SR), '-ac', String(chans.length), '-i', '-', '-compression_level', '8', '-map_metadata', '-1', '-bitexact', file], { input: pcm });
  if (r.status !== 0) throw new Error(`ffmpeg could not write ${file}: ${r.stderr}`);
  return fs.statSync(file).size;
}

// What each weapon is cut from and what is laid under it.
//   near / far: [file, [shot times in the file...]]            rate: replay speed (pitch)            len: seconds of the recording kept
//   low: low-shelf boost in dB    punch: [from Hz, to Hz, decay s, level]    drive: saturation    lp: low-pass (suppressed pistol)
//   slap: level of the wall echoes    tail: [seconds to fall 60 dB, level]    farTail: the same for the distant file
const GUNS = {
  rifle:   { near: ['AR-15/D_32P.wav', [0.70, 5.65]], far: ['AR-15/D_24P.wav', [0.55, 3.91]], rate: 1, len: 0.45, low: 4, punch: [190, 80, 0.035, 0.16], drive: 1.5, slap: 0.22, tail: [1.4, 0.15], farTail: [1.7, 0.2] },
  heavy:   { near: ['SKS/U_14P.wav', [3.58, 6.75, 10.21]], far: ['SKS/U_19P.wav', [2.61, 8.02]], rate: 0.8, len: 0.5, low: 6, punch: [150, 60, 0.05, 0.22], drive: 1.9, slap: 0.24, tail: [1.6, 0.16], farTail: [2.0, 0.22] },
  sniper:  { near: ['Mosin Nagant/M_21P.wav', [1.03, 5.02, 9.15]], far: ['Mosin Nagant/M_26P.wav', [1.14, 6.10]], rate: 0.86, len: 0.6, low: 6, punch: [155, 64, 0.06, 0.24], drive: 2.1, slap: 0.3, tail: [2.3, 0.2], farTail: [2.8, 0.26] },
  pierce:  { near: ['Tikka/W_29P.wav', [0.58]], far: ['Tikka/W_24P.wav', [0.75]], rate: 0.72, len: 0.7, low: 7, punch: [135, 56, 0.09, 0.3], drive: 2.4, slap: 0.32, tail: [2.8, 0.24], farTail: [3.0, 0.28], rail: true },
  shotgun: { near: ['Nova/O_21P.wav', [0.43, 3.46]], far: ['Nova/O_17P.wav', [0.69, 3.71]], rate: 0.94, len: 0.55, low: 6, punch: [150, 58, 0.06, 0.25], drive: 2.0, slap: 0.26, tail: [1.5, 0.17], farTail: [1.9, 0.22] },
  minigun: { near: ['AK-47/C_28P.wav', [0.61, 3.26, 6.02, 9.16]], far: ['AK-47/C_31P.wav', [0.34, 4.40]], rate: 1.04, len: 0.3, low: 3, punch: [170, 75, 0.03, 0.12], drive: 1.6, slap: 0.12, tail: [0.9, 0.1], farTail: [1.3, 0.16] },
  smg:     { near: ['Carl Gustav M45/G_31P.wav', [0.31, 3.50, 6.73]], far: ['Carl Gustav M45/G_20P.wav', [0.35, 2.26]], rate: 1.03, len: 0.4, low: 3, punch: [200, 90, 0.03, 0.1], drive: 1.4, slap: 0.16, tail: [0.8, 0.1], farTail: [1.2, 0.16] },
  turret:  { near: ['PPSh/P_30P.wav', [0.97, 4.39, 8.24]], far: ['PPSh/P_16P.wav', [0.29, 5.25]], rate: 0.95, len: 0.4, low: 3, punch: [180, 80, 0.03, 0.12], drive: 1.5, slap: 0.16, tail: [0.9, 0.11], farTail: [1.3, 0.17] },
  // a .22 pistol is the closest thing in the library to a suppressed shot: a small dull pop, here with its top taken off
  pistol:  { near: ['Ruger Mark III/R_35P.wav', [0.48, 4.48, 4.81]], rate: 0.9, len: 0.25, low: 3, lp: 2600, punch: [160, 90, 0.02, 0.08], drive: 1.2, slap: 0.05, tail: [0.35, 0.05], action: true },
  // the tank's main gun: a full-bore rifle slowed to less than half speed over a long low thump
  cannon:  { near: ['Mosin Nagant/M_21P.wav', [14.14, 9.15]], far: ['Mosin Nagant/M_26P.wav', [10.74]], rate: 0.4, len: 1.4, low: 8, punch: [80, 28, 0.35, 0.6], drive: 2.6, slap: 0.3, tail: [3.6, 0.3], farTail: [4.0, 0.34], boom: true },
};

const report = [];
for (const [name, g] of Object.entries(GUNS)) {
  g.near[1].forEach((t, v) => {
    const s = load(g.near[0]), at = onset(s, t), seed = name.length * 7919 + v * 104729 + 17, tailT = g.tail[0], n = N(Math.min(4.2, g.len + 0.1 + tailT * 0.85));
    const lag = lagOf(s, at);                 // line the two channels up, or the shot leans to the ear whose microphone was closer
    const raw = [cut(s.L, at + Math.max(0, lag), g.len, g.rate), cut(s.R, at + Math.max(0, -lag), g.len, g.rate)], k = 1 / Math.max(peak(raw[0]), peak(raw[1]));
    const common = tail(n, rng(seed), tailBands(tailT), 0.035), rail = g.rail ? railLayer(seed) : null, boom = g.boom ? boomLayer(seed) : null;
    const out = raw.map((x, ch) => {
      gain(fade(x, 0, Math.min(0.2, g.len * 0.4)), k);
      if (g.lp) bq(x, 'lp', g.lp, 0.6);
      bq(x, 'ls', 170, 0.7, g.low);
      const y = new Float32Array(n);
      mix(y, x);
      mix(y, shape(tone(N(0.9), glide(g.punch[0], g.punch[1], 0.014)), xd(g.punch[2])), 72 / SR, g.punch[3]);
      if (boom) mix(y, boom, 0.002, 1.1);
      if (rail) mix(y, rail, 0, 0.5);
      if (g.action) mix(y, action(rng(seed + 5)), 0.016, 0.22);
      norm(y); sat(y, g.drive);
      // slap echoes off the walls around: the shot itself, later and duller, a different set for each ear
      const far = name === 'cannon' ? 1.8 : 1;
      for (const [d, lvl, lp] of ch ? [[0.14, 0.9, 2100], [0.27, 0.6, 1300], [0.45, 0.36, 800]] : [[0.11, 1, 2400], [0.23, 0.65, 1500], [0.39, 0.4, 950]]) mix(y, bq(copy(x, 0, Math.min(x.length, N(0.14 * far))), 'lp', lp, 0.6), d * far, lvl * g.slap);
      mix(y, common, 0, g.tail[1] * 0.7);
      mix(y, tail(n, rng(seed + 31 + ch * 97), tailBands(tailT), 0.035), 0, g.tail[1] * 0.55);
      return y;
    });
    const m = 0.97 / Math.max(peak(out[0]), peak(out[1]));
    out.forEach((y) => fade(gain(y, m), 0, 0.25));
    report.push([`${name}_n${v}`, 2, n / SR, writeFlac(`${name}_n${v}`, out)]);
  });
  if (!g.far) continue;
  g.far[1].forEach((t, v) => {
    const s = load(g.far[0]), at = onset(s, t), seed = name.length * 3571 + v * 15485863 + 5, tailT = g.farTail[0], len = Math.max(1.1, g.len * 1.6), n = N(Math.min(4.6, len * 0.5 + tailT * 0.9));
    const x = cut(s.L, at, len, g.rate), r = cut(s.R, at, len, g.rate);
    for (let i = 0; i < x.length; i++) x[i] = (x[i] + r[i]) * 0.5;
    norm(fade(x, 0, 0.45)); bq(x, 'ls', 160, 0.7, g.low * 0.6);
    const y = new Float32Array(n);
    mix(y, x);
    if (g.boom) mix(y, bq(boomLayer(seed), 'lp', 700, 0.6), 0.004, 0.8);
    norm(y); sat(y, 1 + (g.drive - 1) * 0.5);
    mix(y, tail(n, rng(seed), tailBands(tailT, true), 0.07), 0, g.farTail[1]);
    for (const [d, lvl, lp] of [[0.31, 0.3, 1100], [0.56, 0.2, 700], [0.86, 0.12, 500]]) mix(y, bq(copy(x, 0, N(0.3)), 'lp', lp, 0.6), d, lvl);
    fade(norm(y, 0.97), 0, 0.3);
    report.push([`${name}_f${v}`, 1, n / SR, writeFlac(`${name}_f${v}`, [y])]);
  });
}

/** the roll-off after a shot between buildings: lows hang on, highs are gone almost at once */
function tailBands(T, far = false) {
  return far ? [[150, 0.7, T, 1], [420, 0.7, T * 0.85, 0.8], [1100, 0.7, T * 0.5, 0.3], [2600, 0.7, T * 0.22, 0.06]]
    : [[170, 0.7, T, 1], [480, 0.7, T * 0.85, 0.85], [1300, 0.7, T * 0.55, 0.5], [3400, 0.7, T * 0.28, 0.2], [7000, 0.7, T * 0.14, 0.06]];
}
/** the Falcon's piercing round: a capacitor bank letting go under the rifle's report */
function railLayer(seed) {
  const r = rng(seed + 777), n = N(0.7), x = new Float32Array(n);
  mix(x, norm(shape(bq(noise(n, r), 'bp', 1900, 5), (t) => Math.exp(-t / 0.05) * (0.6 + 0.4 * Math.sin(t * 860)))), 0, 0.8);
  mix(x, modal(n, [[212, 0.22, 1], [423, 0.16, 0.6], [1270, 0.07, 0.35], [2540, 0.04, 0.2]], r), 0, 0.5);
  for (let i = 0; i < 14; i++) mix(x, norm(shape(bq(noise(N(0.012), r), 'hp', 3000, 0.7), xd(0.002))), 0.02 + r() * 0.3, 0.5 * (1 - i / 16));
  return norm(x);
}
/** the body of the cannon: a burst of noise whose top closes in half a second */
function boomLayer(seed) {
  const r = rng(seed + 4242), n = N(1.6), x = noise(n, r); let z = 0;
  for (let i = 0; i < n; i++) { const t = i / SR, c = 1 - Math.exp(-6.283 * (90 + 1500 * Math.exp(-t / 0.16)) / SR); z += c * (x[i] - z); x[i] = z * Math.exp(-t / 0.32); }
  return norm(x);
}
/** the slide of a pistol going back and home */
function action(r) {
  const x = new Float32Array(N(0.12));
  for (const [t, f] of [[0, 1], [0.034, 0.82]]) mix(x, modal(N(0.05), [[2150 * f, 0.006, 1], [3480 * f, 0.005, 0.7], [5300 * f, 0.003, 0.5], [820 * f, 0.012, 0.5]], r), t, 1);
  mix(x, norm(shape(bq(noise(N(0.03), r), 'bp', 3600, 1.2), xd(0.004))), 0, 0.5);
  return norm(x);
}

let total = 0;
for (const [f, ch, sec, bytes] of report) { total += bytes; console.log(`${f.padEnd(14)} ${ch === 2 ? 'stereo' : 'mono  '} ${sec.toFixed(2)} s  ${(bytes / 1024).toFixed(0)} KB`); }
console.log(`${report.length} files, ${(total / 1048576).toFixed(2)} MB -> ${OUT}`);
