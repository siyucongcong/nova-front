// Offline DSP kit for the sound bank (sfx/bank.js). Plain arithmetic on Float32Arrays, no WebAudio and no DOM, so the
// same code bakes the sounds in the browser and renders them to .wav files in Node (tools/sfx-render.mjs).
// Everything is mono at SR; filters work in place and return their input so calls can be chained.
export const SR = 48000;
const TAU = Math.PI * 2;

export const N = (sec) => Math.max(1, Math.round(sec * SR));

/** small deterministic random generator (mulberry32): the same seed always bakes the same sound */
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function noise(n, rnd) { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = rnd() * 2 - 1; return x; }

/** RBJ biquad with fixed settings. type: lp hp bp (0 dB peak) pk ls hs */
export function bq(x, type, f, q = 0.707, db = 0) {
  const w = TAU * Math.min(Math.max(f, 10), SR * 0.45) / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = 10 ** (db / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'pk') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
  else {
    const hs = type === 'hs' ? -1 : 1, r = 2 * Math.sqrt(A) * al;
    b0 = A * ((A + 1) - hs * (A - 1) * c + r); b1 = hs * 2 * A * ((A - 1) - hs * (A + 1) * c); b2 = A * ((A + 1) - hs * (A - 1) * c - r);
    a0 = (A + 1) + hs * (A - 1) * c + r; a1 = -hs * 2 * ((A - 1) + hs * (A + 1) * c); a2 = (A + 1) + hs * (A - 1) * c - r;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let z1 = 0, z2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; }
  return x;
}

/** state-variable filter whose cutoff moves: f is a function of time (seconds) giving Hz. mode: lp bp hp */
export function sweep(x, mode, f, q = 0.707) {
  const k = 1 / q; let ic1 = 0, ic2 = 0, a1 = 0, a2 = 0, a3 = 0;
  for (let i = 0; i < x.length; i++) {
    if ((i & 15) === 0) { const g = Math.tan(Math.PI * Math.min(Math.max(f(i / SR), 12), SR * 0.45) / SR); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; }
    const v3 = x[i] - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
    x[i] = mode === 'lp' ? v2 : mode === 'bp' ? v1 : x[i] - k * v1 - v2;
  }
  return x;
}

/** multiply by an envelope: fn(seconds) -> gain */
export function shape(x, fn) { for (let i = 0; i < x.length; i++) x[i] *= fn(i / SR); return x; }
/** envelopes. xd: instant attack, exponential decay. ad: linear attack then exponential decay. hold: flat then decay */
export const xd = (tau) => (t) => Math.exp(-t / tau);
export const ad = (att, tau) => (t) => (t < att ? t / att : Math.exp(-(t - att) / tau));
export const swell = (att, tau, pow = 2) => (t) => (t < att ? (t / att) ** pow : Math.exp(-(t - att) / tau));
/** exponential glide from a to b with time constant tp (for pitches and cutoffs) */
export const glide = (a, b, tp) => (t) => b + (a - b) * Math.exp(-t / tp);

/** sine whose pitch follows f(seconds) */
export function tone(n, f, phase = 0) { const x = new Float32Array(n); let p = phase; for (let i = 0; i < n; i++) { x[i] = Math.sin(p); p += TAU * f(i / SR) / SR; } return x; }
/** band-limited sawtooth (polyBLEP) or pulse whose pitch follows f(seconds); width only matters for 'pulse' */
export function osc(n, type, f, width = 0.5, phase = 0) {
  const x = new Float32Array(n); let p = phase % 1;
  const blep = (t, dt) => (t < dt ? ((t /= dt), t + t - t * t - 1) : t > 1 - dt ? ((t = (t - 1) / dt), t * t + t + t + 1) : 0);
  for (let i = 0; i < n; i++) {
    const dt = Math.min(0.45, f(i / SR) / SR);
    if (type === 'saw') x[i] = 2 * p - 1 - blep(p, dt);
    else { const p2 = (p + 1 - width) % 1; x[i] = (p < width ? 1 : -1) + blep(p, dt) - blep(p2, dt); }
    p += dt; if (p >= 1) p -= 1;
  }
  return x;
}
/** struck metal, glass, wood: a sum of decaying partials [[Hz, decay seconds, level], ...] */
export function modal(n, parts, rnd) {
  const x = new Float32Array(n);
  for (const [f, tau, amp] of parts) { const w = TAU * f / SR, ph = rnd ? rnd() * TAU : 0, k = Math.exp(-1 / (tau * SR)); let e = amp; const m = Math.min(n, N(tau * 9)); for (let i = 0; i < m; i++) { x[i] += e * Math.sin(w * i + ph); e *= k; } }
  return x;
}

/** tanh saturation, output back at full scale: the glue that turns thin layers into one loud event */
export function sat(x, drive) { const k = 1 / Math.tanh(drive); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * drive) * k; return x; }
export function gain(x, g) { for (let i = 0; i < x.length; i++) x[i] *= g; return x; }
export function peak(x) { let m = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > m) m = a; } return m; }
export function norm(x, to = 1) { const m = peak(x); return m > 1e-9 ? gain(x, to / m) : x; }
export function mix(dst, src, at = 0, g = 1) { const o = Math.round(at * SR), n = Math.min(src.length, dst.length - o); for (let i = Math.max(0, -o); i < n; i++) dst[o + i] += src[i] * g; return dst; }
export function fade(x, tin = 0, tout = 0) {
  const a = Math.min(x.length, N(tin)), b = Math.min(x.length, N(tout));
  if (tin > 0) for (let i = 0; i < a; i++) x[i] *= i / a;
  if (tout > 0) for (let i = 0; i < b; i++) x[x.length - 1 - i] *= i / b;
  return x;
}
export function reverse(x) { return x.reverse(); }
export function copy(x, from = 0, len = x.length - from) { return x.slice(from, from + len); }

/** filtered noise as one normalized layer: type/f/q as bq, env an envelope function */
export function nz(rnd, sec, type, f, q, env) { return norm(shape(bq(noise(N(sec), rnd), type, f, q), env)); }
/** the same with a moving filter: f is a function of time */
export function nzs(rnd, sec, mode, f, q, env) { return norm(shape(sweep(noise(N(sec), rnd), mode, f, q), env)); }

/** the air after the bang: bands of noise [[Hz, q, seconds to fall 60 dB, level]], each swelling in over `rise` */
export function tail(n, rnd, bands, rise = 0.03) {
  const x = new Float32Array(n);
  for (const [f, q, t60, lvl] of bands) { if (lvl <= 0) continue; const k = 6.908 / t60; mix(x, norm(shape(bq(noise(n, rnd), 'bp', f, q), (t) => (1 - Math.exp(-t / rise)) * Math.exp(-k * t))), 0, lvl); }
  return x;
}
/** delayed, duller copies of the first `len` seconds of src added to dst: [[delay seconds, level, low-pass Hz], ...] */
export function echoes(dst, src, len, taps) { for (const [d, g, lp] of taps) mix(dst, bq(copy(src, 0, Math.min(src.length, N(len))), 'lp', lp, 0.6), d, g); return dst; }
/** many small events scattered in time: make(i, rnd) returns one grain, when(rnd) its start in seconds, lvl(t) its level */
export function grains(dst, rnd, count, when, make, lvl = () => 1) { for (let i = 0; i < count; i++) { const t = when(rnd); mix(dst, make(i, rnd), t, lvl(t) * (0.5 + rnd() * 0.5)); } return dst; }

/** make a sound loop without a click: the last xf seconds are folded into the first (equal power) */
export function loopify(x, xf) {
  const m = N(xf), n = x.length - m, y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = x[i];
  for (let i = 0; i < m; i++) { const k = i / m; y[i] = x[i] * Math.sqrt(k) + x[n + i] * Math.sqrt(1 - k); }
  return y;
}

/** impulse response for the game's one shared reverb: open ground between buildings (a slap, then a dull roll-off) */
export function outdoorIR(seed, seconds = 2.2) {
  const n = N(seconds), out = [];
  for (let ch = 0; ch < 2; ch++) {
    const r = rng(seed + ch * 7919), x = new Float32Array(n);
    mix(x, shape(bq(noise(n, r), 'lp', 5200, 0.6), (t) => (1 - Math.exp(-t / 0.012)) * Math.exp(-6.908 * t / 0.7)), 0.018, 0.5);
    mix(x, shape(bq(noise(n, r), 'lp', 1500, 0.6), (t) => (1 - Math.exp(-t / 0.05)) * Math.exp(-6.908 * t / seconds)), 0.03, 0.75);
    mix(x, shape(bq(noise(n, r), 'lp', 420, 0.6), (t) => (1 - Math.exp(-t / 0.09)) * Math.exp(-6.908 * t / (seconds * 1.2))), 0.04, 0.9);
    for (let i = 0; i < 9; i++) { const d = 0.035 + r() * 0.42, e = shape(bq(noise(N(0.02), r), 'lp', 2600 - d * 3500, 0.7), xd(0.004)); mix(x, norm(e), d, 0.55 * Math.exp(-d * 4.5)); }
    out.push(fade(norm(x, 0.5), 0, 0.3));
  }
  return out;
}
