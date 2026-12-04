// The sound bank: every sound of the game that is not a recording, as a recipe that bakes one mono Float32Array at SR.
// audio.js bakes a sound the first time it is needed (a few milliseconds) and keeps the buffer; tools/sfx/render.mjs
// bakes them all to .wav files so they can be listened to and measured outside the game.
//
// House rules, so that nothing sounds like a toy again:
//  - no bare oscillators and no pitch sweeps you can whistle; a tone is either a low thump, a struck object (modal:
//    partials that are NOT in a musical ratio and die quickly) or it goes through a filter and saturation first
//  - every event has weight (something under 200 Hz), a body and a short hard edge, glued together with sat()
//  - cues for the player (kill, streak, UI) are impacts and clicks, never melodies
import { SR, N, rng, noise, bq, sweep, shape, xd, ad, swell, glide, tone, osc, modal, sat, gain, norm, mix, fade, reverse, copy, nz, nzs, tail, echoes, grains, loopify } from './dsp.js';

const B = {};                       // one-shot recipes: name -> (random) -> Float32Array
const L = {};                       // loop recipes: name -> (random) -> Float32Array that repeats seamlessly
/** how many different takes of a sound exist (default 1); the game picks one at random each time */
export const VARIANTS = { whiz: 3, step: 4, impact_dirt: 3, impact_metal: 3, deflect: 3, glass: 2, wood: 2, hit: 2, claw: 2, zap: 2, boom0_n: 2, boom1_n: 2, boom2_n: 3, boom2_f: 2 };

const buf = (sec) => new Float32Array(N(sec));
const TWO_PI = Math.PI * 2;
/** a bell-shaped envelope from 0 to len seconds (for whooshes) */
const bell = (len, pow = 1) => (t) => (t < len ? Math.sin(Math.PI * t / len) ** (2 * pow) : 0);
/** metal on metal: the action of a gun, a latch, a ratchet. f scales the pitch, so smaller parts ring higher */
function clack(r, f = 1, ring = 1) {
  const x = buf(0.09);
  mix(x, modal(x.length, [[1250 * f, 0.011 * ring, 1], [2140 * f, 0.008 * ring, 0.7], [3350 * f, 0.006 * ring, 0.5], [5100 * f, 0.004 * ring, 0.3], [470 * f, 0.016, 0.55]], r));
  mix(x, nz(r, 0.03, 'bp', 2600 * f, 1.4, xd(0.0035)), 0, 0.6);
  return norm(x);
}
/** a low thump: a sine that drops from f0 to f1 in a few milliseconds and dies in `dec` */
const thump = (f0, f1, dec, sec = dec * 7) => shape(tone(N(sec), glide(f0, f1, 0.014)), xd(dec));
/** sparks, static, arcing: n hard little ticks between t0 and t1, thinning out towards the end */
function crackle(x, r, n, t0, t1, lvl = 1, hz = 3500) { return grains(x, r, n, (q) => t0 + (t1 - t0) * q() ** 1.7, (i, q) => nz(q, 0.01, 'hp', hz * (0.7 + q() * 0.8), 0.7, xd(0.0012 + q() * 0.002)), (t) => lvl * (1 - 0.7 * (t - t0) / (t1 - t0 + 1e-6))); }
/** falling dirt and rubble after a blast */
function debris(x, r, n, t0, t1, lvl = 1) { return grains(x, r, n, (q) => t0 + (t1 - t0) * q() ** 1.5, (i, q) => nz(q, 0.05, 'bp', 700 + q() * 2800, 1.5 + q() * 2, xd(0.003 + q() * 0.012)), (t) => lvl * (1 - 0.8 * (t - t0) / (t1 - t0))); }
const finish = (x, drive = 1.6, out = 0.05, to = 0.97) => fade(norm(drive > 0 ? sat(norm(x), drive) : x, to), 0, out);

// ---------------------------------------------------------------------------------------------------------------------
// Gunshots without the recordings (client/assets/sfx/*.flac missing or still loading): crack + body + low end, hard
// saturation, wall slaps and a tail. [crack Hz, crack s, body Hz, body s, low Hz, low s, [punch from, to, s, lvl], drive, tail s, tail lvl]
const GUN = {
  rifle: [2800, 0.012, 700, 0.04, 230, 0.055, [190, 80, 0.035, 0.45], 2.4, 1.4, 0.15],
  heavy: [2000, 0.015, 420, 0.06, 180, 0.08, [150, 60, 0.05, 0.6], 3.0, 1.6, 0.16],
  sniper: [2300, 0.018, 450, 0.075, 170, 0.11, [155, 64, 0.06, 0.7], 3.3, 2.3, 0.2],
  pierce: [2000, 0.02, 380, 0.09, 150, 0.14, [135, 56, 0.09, 0.8], 3.6, 2.8, 0.24],
  shotgun: [1700, 0.018, 400, 0.07, 185, 0.09, [150, 58, 0.06, 0.7], 3.0, 1.5, 0.17],
  minigun: [2500, 0.009, 560, 0.028, 210, 0.035, [170, 75, 0.03, 0.4], 2.4, 0.9, 0.1],
  smg: [3200, 0.008, 900, 0.03, 260, 0.035, [200, 90, 0.03, 0.35], 2.0, 0.8, 0.1],
  turret: [2700, 0.01, 780, 0.032, 240, 0.04, [180, 80, 0.03, 0.4], 2.2, 0.9, 0.11],
  cannon: [1100, 0.03, 300, 0.25, 120, 0.4, [80, 28, 0.35, 1.0], 3.8, 3.6, 0.3],
};
const gunTail = (T, far) => (far ? [[150, 0.7, T, 1], [420, 0.7, T * 0.85, 0.8], [1100, 0.7, T * 0.5, 0.3]] : [[170, 0.7, T, 1], [480, 0.7, T * 0.85, 0.85], [1300, 0.7, T * 0.55, 0.5], [3400, 0.7, T * 0.28, 0.2]]);
function gun(k, far) {
  return (r) => {
    const [cf, ct, bf, bt, lf, lt, pu, drive, T, tl] = GUN[k], j = () => 0.94 + r() * 0.12, big = k === 'cannon' ? 2 : 1;
    const n = N(0.3 + T * (far ? 1.1 : 0.85)), d = buf(0.5 * big);
    if (!far) mix(d, nz(r, 0.03, 'hp', 2200, 0.7, xd(0.003)), 0, 0.9);
    mix(d, nz(r, 0.2, 'bp', cf * j(), 0.7, xd(ct)), 0, far ? 0.3 : 1);
    mix(d, nz(r, 0.4 * big, 'bp', bf * j(), 0.8, xd(bt)), 0, 1);
    mix(d, nz(r, 0.5 * big, 'lp', lf * j(), 0.7, xd(lt)), 0, 0.9);
    mix(d, thump(pu[0], pu[1], pu[2], 0.45 * big), 0, pu[3]);
    sat(norm(d), drive);
    if (far) fade(bq(d, 'lp', 1400, 0.6), 0.004, 0);
    const x = new Float32Array(n);
    mix(x, d);
    echoes(x, d, 0.12 * big, far ? [[0.31, 0.3, 1100], [0.56, 0.2, 700], [0.86, 0.12, 500]] : [[0.11 * big, 0.2, 2300], [0.24 * big, 0.13, 1400], [0.4 * big, 0.08, 900]]);
    mix(x, tail(n, r, gunTail(T, far), far ? 0.07 : 0.035), 0, tl * (far ? 1.5 : 1));
    return fade(norm(x, 0.97), 0, 0.25);
  };
}
for (const k in GUN) { B[k + '_n'] = gun(k, false); B[k + '_f'] = gun(k, true); }
// the suppressed pistols: a dull pop, gas, and the slide
B.pistol_n = (r) => {
  const x = buf(0.5);
  mix(x, nz(r, 0.12, 'lp', 1700, 0.7, xd(0.014)), 0, 1); mix(x, nz(r, 0.12, 'bp', 520, 0.9, xd(0.022)), 0, 0.8);
  mix(x, nz(r, 0.1, 'hp', 3200, 0.7, ad(0.004, 0.028)), 0.004, 0.2); mix(x, thump(150, 80, 0.022), 0, 0.4);
  sat(norm(x), 1.5);
  mix(x, clack(r, 1.15), 0.016, 0.3); mix(x, clack(r, 0.95), 0.05, 0.22);
  mix(x, tail(x.length, r, [[400, 0.7, 0.35, 1], [1200, 0.7, 0.2, 0.5]], 0.02), 0, 0.05);
  return finish(x, 0);
};

// ---------------------------------------------------------------------------------------------------------------------
// Explosions. size 0: a slam or a small charge, 1: grenade, rocket, tank shell, 2: bomb, tank going up
function boom(s, far) {
  return (r) => {
    const T = 2.4 + s * 0.8, n = N(0.4 + T * 0.9), d = buf(1.6 + s * 0.3);
    if (!far) mix(d, nz(r, 0.06, 'hp', 1400, 0.7, xd(0.007)), 0, 0.8);
    mix(d, nzs(r, 1.5, 'lp', glide(2600 - s * 300, 100, 0.09 + s * 0.035), 0.6, xd(0.2 + s * 0.07)), 0, 1.2);
    mix(d, nz(r, 0.8, 'bp', 360 - s * 50, 0.8, xd(0.12 + s * 0.04)), 0, 0.8);
    mix(d, thump(98 - s * 12, 34 - s * 4, 0.3 + s * 0.12, 1.6 + s * 0.3), 0, 0.55 + s * 0.2);
    sat(norm(d), 2.6 + s * 0.4);
    if (far) fade(bq(d, 'lp', 650, 0.6), 0.012, 0);
    const x = new Float32Array(n);
    mix(x, d);
    debris(x, r, far ? 8 : 26 + s * 22, 0.12, 1.3 + s * 0.5, far ? 0.08 : 0.2);
    echoes(x, d, 0.3, far ? [[0.45, 0.3, 600], [0.9, 0.18, 400]] : [[0.33, 0.24, 900], [0.62, 0.15, 600]]);
    mix(x, tail(n, r, [[90, 0.7, T, 1], [220, 0.7, T * 0.9, 0.9], [600, 0.7, T * 0.6, far ? 0.25 : 0.5], [1800, 0.7, T * 0.3, far ? 0.03 : 0.2]], 0.05), 0, far ? 0.4 : 0.28);
    return fade(norm(x, 0.97), 0, 0.4);
  };
}
for (const s of [0, 1, 2]) { B[`boom${s}_n`] = boom(s, false); B[`boom${s}_f`] = boom(s, true); }

// ---------------------------------------------------------------------------------------------------------------------
// The world: things breaking, rounds landing and passing
B.glass = (r) => {
  const x = buf(0.95);
  mix(x, nz(r, 0.08, 'hp', 2500, 0.7, xd(0.018)), 0, 1); mix(x, nzs(r, 0.3, 'bp', glide(5600, 3200, 0.1), 1.2, xd(0.07)), 0, 0.7); mix(x, nz(r, 0.06, 'bp', 700, 1, xd(0.014)), 0, 0.4);
  grains(x, r, 34, (q) => 0.015 + 0.7 * q() ** 2.2, (i, q) => { const f = 2600 + q() * 7000; return modal(N(0.12), [[f, 0.006 + q() * 0.03, 1], [f * 1.47, 0.005 + q() * 0.015, 0.5]], q); }, (t) => 0.3 * (1 - t));
  return finish(x, 1.3, 0.1);
};
B.wood = (r) => {
  const x = buf(0.55);
  mix(x, nz(r, 0.06, 'lp', 1800, 0.7, xd(0.011)), 0, 1); mix(x, modal(N(0.2), [[205, 0.03, 1], [342, 0.022, 0.6], [618, 0.015, 0.4], [1090, 0.009, 0.25]], r), 0, 0.8);
  grains(x, r, 7, (q) => 0.004 + q() * 0.2, (i, q) => nz(q, 0.04, 'bp', 500 + q() * 1300, 3, xd(0.003 + q() * 0.008)), () => 0.7);
  mix(x, nz(r, 0.35, 'bp', 2200, 1, ad(0.02, 0.07)), 0.01, 0.22);
  return finish(x, 1.9, 0.08);
};
B.impact_dirt = (r) => {
  const x = buf(0.28);
  mix(x, nz(r, 0.1, 'lp', 520, 0.8, xd(0.02)), 0, 1); mix(x, nz(r, 0.15, 'bp', 1400 + r() * 1300, 0.9, xd(0.028)), 0, 0.7);
  grains(x, r, 5, (q) => 0.02 + q() * 0.12, (i, q) => nz(q, 0.01, 'hp', 3000, 0.7, xd(0.002)), () => 0.25);
  return finish(x, 1.6, 0.05);
};
B.impact_metal = (r) => {
  const x = buf(0.4), f = 900 + r() * 700;
  mix(x, modal(x.length, [[f, 0.085, 1], [f * 1.58, 0.06, 0.7], [f * 2.31, 0.045, 0.5], [f * 3.05, 0.03, 0.35], [f * 4.42, 0.02, 0.22], [190, 0.03, 0.5]], r)); mix(x, nz(r, 0.02, 'hp', 4000, 0.7, xd(0.002)), 0, 0.8);
  return finish(x, 1.7, 0.05);
};
// a round going past the ear: the crack of the shock wave, then the air it tore
B.whiz = (r) => {
  const x = buf(0.22);
  mix(x, nz(r, 0.02, 'hp', 3000, 0.7, xd(0.0014)), 0, 1); mix(x, nzs(r, 0.2, 'bp', glide(6200 + r() * 1500, 1300, 0.05), 5, ad(0.004, 0.045)), 0.002, 0.6);
  return finish(x, 1.2, 0.03);
};

// ---------------------------------------------------------------------------------------------------------------------
// Feedback to the player: hits given and taken, kills, streaks
B.hit = (r) => { const x = buf(0.09); mix(x, nz(r, 0.03, 'bp', 2600, 1.5, xd(0.004)), 0, 1); mix(x, modal(N(0.06), [[1150 + r() * 120, 0.011, 0.5]], r)); mix(x, nz(r, 0.05, 'lp', 300, 0.8, xd(0.012)), 0, 0.5); return finish(x, 1.5, 0.02); };
// a round on a helmet
B.hit_head = (r) => { const x = buf(0.3); mix(x, B.hit(r), 0, 0.8); mix(x, modal(x.length, [[2350, 0.07, 1], [3620, 0.05, 0.6], [5480, 0.03, 0.35], [880, 0.02, 0.4]], r), 0, 0.7); return finish(x, 1.4, 0.05); };
B.hit_kill = (r) => { const x = buf(0.25); mix(x, B.hit(r), 0, 1); mix(x, thump(140, 60, 0.05), 0, 0.8); return finish(x, 1.8, 0.04); };
function hurt(heavy) {
  return (r) => {
    const x = buf(heavy ? 1.5 : 0.35), d = buf(0.3);
    mix(d, thump(150, 55, heavy ? 0.09 : 0.065), 0, 1); mix(d, nz(r, 0.15, 'lp', 700, 0.8, xd(0.035)), 0, 0.8); mix(d, nz(r, 0.06, 'bp', 2000, 1.2, xd(0.012)), 0, 0.7);
    mix(x, sat(norm(d), 2.2));
    if (heavy) { const n = N(1.4), ring = buf(1.4); for (let i = 0; i < n; i++) { const t = i / SR; ring[i] = (Math.sin(TWO_PI * 4120 * t) + 0.6 * Math.sin(TWO_PI * 4173 * t)) * Math.min(1, t / 0.04) * Math.exp(-t / 0.42); } mix(x, ring, 0.02, 0.035); }   // ears ringing
    return fade(norm(x, 0.97), 0, 0.08);
  };
}
B.hurt = hurt(false); B.hurt_heavy = hurt(true);
B.heartbeat = (r) => {
  const x = buf(0.5);
  mix(x, shape(tone(N(0.25), glide(72, 42, 0.03)), ad(0.008, 0.05)), 0, 1); mix(x, shape(tone(N(0.25), glide(60, 38, 0.03)), ad(0.008, 0.06)), 0.17, 0.75);
  mix(x, nz(r, 0.1, 'lp', 110, 0.8, ad(0.006, 0.03)), 0, 0.4); mix(x, nz(r, 0.1, 'lp', 100, 0.8, ad(0.006, 0.03)), 0.17, 0.3);
  return finish(bq(x, 'lp', 220, 0.7), 1.4, 0.05);
};
// Kill confirmed: a dull punch and a hard metallic tick on top of it, the way a round sounds going into a steel plate.
// A second, third, fourth kill in a row adds ticks and weight; nothing rises in pitch.
function kill(c) {
  return (r) => {
    const x = buf(0.75), f = 940;
    const tick = (at, lvl, det) => { mix(x, modal(N(0.3), [[f * det, 0.034, 1], [f * 1.34 * det, 0.03, 0.8], [f * 1.87 * det, 0.024, 0.7], [f * 2.53 * det, 0.018, 0.55], [f * 3.21 * det, 0.013, 0.45], [f * 4.07 * det, 0.009, 0.35]], r), at, 0.5 * lvl); mix(x, nz(r, 0.02, 'bp', 3200, 0.8, xd(0.003)), at, 0.6 * lvl); };
    mix(x, sat(norm(mix(mix(buf(0.6), thump(125, 48, 0.07 + c * 0.012), 0, 1), nz(r, 0.2, 'lp', 260, 0.8, xd(0.03)), 0, 0.6)), 2.2), 0, 0.9 + c * 0.05);
    tick(0, 1, 1);
    if (c >= 2) tick(0.072, 0.75, 1.035);
    if (c >= 3) { tick(0.144, 0.62, 1.07); mix(x, nz(r, 0.3, 'lp', 150, 0.8, xd(0.09)), 0, 0.5); }
    if (c >= 4) { tick(0.216, 0.5, 1.1); mix(x, thump(72, 34, 0.2), 0.01, 0.7); }
    return finish(x, 1.5, 0.08);
  };
}
for (const c of [1, 2, 3, 4]) B['kill' + c] = kill(c);
// headshot: the helmet rings
B.kill_head = (r) => { const x = buf(0.6); mix(x, modal(x.length, [[2740, 0.11, 0.6], [4130, 0.08, 0.4], [5890, 0.05, 0.25], [1630, 0.05, 0.45], [1090, 0.03, 0.4]], r), 0.004); mix(x, nz(r, 0.03, 'hp', 3500, 0.7, xd(0.004)), 0, 0.7); return finish(x, 1.3, 0.1); };
// Streak / multi-kill stinger: air sucked in, then one heavy hit with a dark brass growl and an anvil under it.
// Higher tiers are longer and thicker and hit twice; there is no tune to it.
function streak(tier) {
  return (r) => {
    const x = buf(1.5 + tier * 0.25), t0 = 0.16, long = 0.4 + tier * 0.1;
    mix(x, norm(shape(sweep(noise(N(t0), r), 'bp', (t) => 400 + 2400 * (t / t0) ** 2, 1.5), (t) => (t / t0) ** 2.5)), 0, 0.3);
    const hit = (at, lvl) => {
      const d = buf(1.2);
      mix(d, thump(92, 36, 0.24 + tier * 0.05, 1.2), 0, 1); mix(d, nz(r, 0.4, 'lp', 420, 0.8, xd(0.07)), 0, 0.8); mix(d, nz(r, 0.05, 'hp', 2500, 0.7, xd(0.005)), 0, 0.4);
      mix(x, sat(norm(d), 2.4), at, lvl);
      mix(x, modal(N(1.2), [[412, 0.5, 1], [657, 0.38, 0.7], [1031, 0.3, 0.5], [1594, 0.22, 0.35], [2333, 0.15, 0.25], [3127, 0.1, 0.15]], r), at, lvl * (0.16 + tier * 0.04));
    };
    if (tier >= 3) { hit(t0, 0.7); hit(t0 + 0.21, 1); } else hit(t0, 1);
    const b0 = t0 + (tier >= 3 ? 0.21 : 0), nb = N(long * 3 + 0.3), br = new Float32Array(nb);
    for (const [hz, lvl] of [[55, 1], [82.4, tier >= 2 ? 0.7 : 0], [110, tier >= 3 ? 0.6 : 0.3], [164.8, tier >= 4 ? 0.4 : 0]]) if (lvl) { mix(br, osc(nb, 'saw', () => hz * 1.004), 0, lvl * 0.5); mix(br, osc(nb, 'saw', () => hz * 0.996, 0.5, 0.37), 0, lvl * 0.5); }
    sweep(br, 'lp', (t) => 240 + 1500 * Math.exp(-t / (0.22 + tier * 0.04)), 0.9); shape(br, swell(0.02, long, 1));
    mix(x, sat(norm(br), 3), b0, 0.5);
    mix(x, tail(x.length, r, [[110, 0.7, 1.4, 1], [320, 0.7, 1.1, 0.7], [900, 0.7, 0.7, 0.3]], 0.05), b0, 0.12);
    return finish(x, 1.5, 0.3);
  };
}
for (const t of [1, 2, 3, 4]) B['streak' + t] = streak(t);
// Level up: the same family as the streak stinger, lighter, with a second hit a fifth of a second later
B.levelup = (r) => {
  const x = buf(1.6), t0 = 0.12;
  mix(x, norm(shape(sweep(noise(N(t0), r), 'bp', (t) => 500 + 2500 * (t / t0) ** 2, 1.5), (t) => (t / t0) ** 2.5)), 0, 0.25);
  for (const [at, hz, lvl] of [[t0, 73.4, 0.8], [t0 + 0.2, 110, 1]]) {
    mix(x, sat(norm(mix(mix(buf(0.6), thump(hz * 1.4, hz * 0.55, 0.12), 0, 1), nz(r, 0.2, 'lp', 500, 0.8, xd(0.04)), 0, 0.6)), 2), at, lvl * 0.8);
    const nb = N(0.9), br = new Float32Array(nb); mix(br, osc(nb, 'saw', () => hz * 1.003), 0, 0.5); mix(br, osc(nb, 'saw', () => hz * 1.497, 0.5, 0.4), 0, 0.35);
    sweep(br, 'lp', (t) => 300 + 1700 * Math.exp(-t / 0.2), 0.9); shape(br, swell(0.015, 0.3, 1)); mix(x, sat(norm(br), 2.5), at, lvl * 0.4);
    mix(x, modal(N(0.8), [[1244, 0.3, 1], [1873, 0.22, 0.6], [2790, 0.15, 0.4], [4160, 0.1, 0.2]], r), at, lvl * 0.12);
  }
  mix(x, tail(x.length, r, [[160, 0.7, 1.2, 1], [500, 0.7, 0.9, 0.6]], 0.05), t0 + 0.2, 0.1);
  return finish(x, 1.4, 0.3);
};
// Radio traffic for the announcer strip: squelch opens, one or two flat pips through a field radio, squelch closes.
// 0 ally arrives, 1 enemy arrives, 2 information, 3 warning
function announce(kind) {
  return (r) => {
    const seq = [[[620, 0.07], [830, 0.09]], [[740, 0.07], [554, 0.1]], [[700, 0.08]], [[480, 0.1], [480, 0.1]]][kind], x = buf(0.2 + seq.length * 0.13);
    let t = 0.05;
    for (const [hz, len] of seq) { mix(x, fade(osc(N(len), 'pulse', () => hz, 0.5), 0.003, 0.004), t, 0.6); mix(x, fade(gain(bq(noise(N(len), r), 'bp', 1800, 1), 0.3), 0.003, 0.004), t, 1); t += len + 0.035; }
    bq(bq(x, 'hp', 520, 0.8), 'lp', 2500, 0.8); sat(norm(x), 3);
    mix(x, nz(r, 0.06, 'bp', 2200, 1.2, ad(0.003, 0.02)), 0, 0.5); mix(x, nz(r, 0.03, 'bp', 2800, 1.5, xd(0.005)), t, 0.4);
    return finish(bq(x, 'lp', 3200, 0.7), 0, 0.02, 0.9);
  };
}
for (const k of [0, 1, 2, 3]) B['announce' + k] = announce(k);
// menus: a switch, a heavier confirm, a dull refusal
B.ui0 = (r) => { const x = buf(0.05); mix(x, nz(r, 0.02, 'bp', 2400, 2, xd(0.003)), 0, 1); mix(x, modal(N(0.04), [[1180, 0.007, 0.5]], r)); return finish(x, 1.2, 0.01); };
B.ui1 = (r) => { const x = buf(0.16); mix(x, B.ui0(r), 0, 0.8); mix(x, modal(N(0.1), [[640, 0.02, 1], [1290, 0.012, 0.4]], r), 0.06, 0.8); mix(x, nz(r, 0.02, 'bp', 1500, 1.5, xd(0.004)), 0.06, 0.7); mix(x, nz(r, 0.05, 'lp', 300, 0.8, xd(0.012)), 0.06, 0.5); return finish(x, 1.4, 0.02); };
B.ui2 = (r) => { const x = buf(0.2); for (const at of [0, 0.085]) { mix(x, nz(r, 0.06, 'lp', 420, 0.9, xd(0.018)), at, 1); mix(x, shape(tone(N(0.08), () => 142), xd(0.022)), at, 0.8); mix(x, nz(r, 0.01, 'bp', 1200, 2, xd(0.003)), at, 0.3); } return finish(x, 2, 0.03); };

// ---------------------------------------------------------------------------------------------------------------------
// Hands and feet
B.reload0 = (r) => { const x = buf(0.2); mix(x, nzs(r, 0.1, 'bp', glide(1900, 900, 0.04), 2, ad(0.01, 0.035)), 0, 0.5); mix(x, clack(r, 1), 0.035, 1); return finish(x, 1.3, 0.03); };            // magazine out
B.reload1 = (r) => { const x = buf(0.2); mix(x, thump(180, 90, 0.025), 0, 0.9); mix(x, nz(r, 0.05, 'lp', 900, 0.8, xd(0.012)), 0, 0.8); mix(x, clack(r, 0.85), 0.012, 0.9); return finish(x, 1.6, 0.03); };   // magazine home
B.reload2 = (r) => { const x = buf(0.3); mix(x, clack(r, 1.1), 0, 0.9); mix(x, nzs(r, 0.08, 'bp', glide(1500, 2600, 0.04), 2, ad(0.01, 0.03)), 0.02, 0.35); mix(x, clack(r, 0.92, 1.3), 0.09, 1); mix(x, modal(N(0.15), [[3900, 0.04, 0.15]], r), 0.09); return finish(x, 1.4, 0.04); };   // charging handle
B.bolt = (r) => { const x = buf(0.5); mix(x, clack(r, 1.2), 0, 0.7); mix(x, nzs(r, 0.07, 'bp', glide(2200, 1300, 0.03), 2.5, ad(0.01, 0.025)), 0.03, 0.4); mix(x, clack(r, 0.9), 0.09, 0.9); mix(x, nzs(r, 0.07, 'bp', glide(1300, 2300, 0.03), 2.5, ad(0.01, 0.025)), 0.24, 0.4); mix(x, clack(r, 1.0, 1.2), 0.3, 1); mix(x, clack(r, 1.3), 0.345, 0.6); return finish(x, 1.4, 0.04); };
B.pump = (r) => { const x = buf(0.42); mix(x, nzs(r, 0.09, 'bp', glide(900, 1700, 0.05), 1.5, ad(0.02, 0.04)), 0, 0.6); mix(x, clack(r, 0.75, 1.2), 0.065, 1); mix(x, thump(160, 80, 0.02), 0.065, 0.5); mix(x, nzs(r, 0.09, 'bp', glide(1700, 900, 0.05), 1.5, ad(0.02, 0.04)), 0.17, 0.6); mix(x, clack(r, 0.68, 1.3), 0.235, 1); mix(x, thump(140, 70, 0.025), 0.235, 0.6); return finish(x, 1.6, 0.04); };
B.shell = (r) => { const x = buf(0.16); mix(x, nz(r, 0.05, 'bp', 1500, 2, ad(0.01, 0.018)), 0, 0.6); mix(x, clack(r, 1.15), 0.03, 0.8); mix(x, thump(170, 100, 0.015), 0.03, 0.4); return finish(x, 1.3, 0.03); };
B.dry = (r) => { const x = buf(0.07); mix(x, modal(x.length, [[3100, 0.006, 1], [4700, 0.004, 0.6], [1400, 0.01, 0.5]], r)); mix(x, nz(r, 0.01, 'hp', 4000, 0.7, xd(0.002)), 0, 0.8); return finish(x, 1.2, 0.01); };
B.click = (r) => { const x = buf(0.04); mix(x, modal(x.length, [[2300, 0.004, 1], [3900, 0.003, 0.6]], r)); mix(x, nz(r, 0.006, 'hp', 5000, 0.7, xd(0.001)), 0, 0.7); return finish(x, 1.2, 0.008); };
B.locktick = (r) => { const x = buf(0.06); mix(x, modal(x.length, [[1650, 0.011, 1], [2480, 0.008, 0.5], [3900, 0.004, 0.3]], r)); mix(x, nz(r, 0.01, 'bp', 3000, 1.5, xd(0.002)), 0, 0.7); return finish(x, 1.5, 0.01); };
B.swing = (r) => { const x = buf(0.26); mix(x, nzs(r, 0.24, 'bp', (t) => 700 + 4000 * Math.sin(Math.PI * Math.min(1, t / 0.22)) ** 2, 1.8, bell(0.22, 1)), 0.01, 1); return finish(x, 1.2, 0.03); };
B.stab = (r) => { const x = buf(0.25); mix(x, nz(r, 0.1, 'lp', 1300, 0.8, xd(0.025)), 0, 1); mix(x, thump(170, 70, 0.045), 0, 0.85); mix(x, nz(r, 0.06, 'bp', 3200, 1, xd(0.016)), 0.01, 0.3); return finish(x, 1.9, 0.04); };
B.step = (r) => { const x = buf(0.16); mix(x, nz(r, 0.08, 'lp', 380 + r() * 180, 0.9, xd(0.022)), 0, 1); mix(x, nz(r, 0.08, 'bp', 1400 + r() * 900, 0.9, ad(0.006, 0.028)), 0.012, 0.3); mix(x, nz(r, 0.02, 'bp', 3000 + r() * 1500, 2, xd(0.004)), 0.02 + r() * 0.03, 0.08); return finish(x, 1.3, 0.03); };
B.beaststep = (r) => { const x = buf(0.4); mix(x, thump(85, 36, 0.085), 0, 1); mix(x, nz(r, 0.2, 'lp', 300, 0.8, xd(0.05)), 0, 0.8); mix(x, nz(r, 0.1, 'bp', 900, 1, xd(0.03)), 0.01, 0.3); return finish(x, 2, 0.06); };
B.jump = (r) => { const x = buf(0.2); mix(x, nzs(r, 0.16, 'bp', glide(500, 1500, 0.06), 1, ad(0.03, 0.045)), 0, 0.6); mix(x, nz(r, 0.08, 'lp', 300, 0.8, xd(0.02)), 0, 0.6); return finish(x, 1.3, 0.04); };
B.land = (r) => { const x = buf(0.22); mix(x, nz(r, 0.12, 'lp', 420, 0.8, xd(0.03)), 0, 1); mix(x, thump(120, 60, 0.035), 0, 0.7); mix(x, nz(r, 0.04, 'bp', 2200, 1, xd(0.01)), 0.006, 0.25); return finish(x, 1.5, 0.04); };
function slam(big) {
  return (r) => {
    const T = big ? 1.8 : 1.1, x = buf(0.4 + T), d = buf(1);
    mix(d, thump(big ? 72 : 92, 28, big ? 0.32 : 0.2, 1), 0, 1); mix(d, nzs(r, 0.9, 'lp', glide(1500, 90, 0.08), 0.6, xd(big ? 0.28 : 0.16)), 0, 1); mix(d, nz(r, 0.2, 'bp', 1700, 0.8, xd(0.03)), 0, 0.4);
    mix(x, sat(norm(d), 2.8)); debris(x, r, big ? 44 : 20, 0.08, big ? 1.2 : 0.7, 0.2);
    mix(x, tail(x.length, r, [[100, 0.7, T, 1], [260, 0.7, T * 0.85, 0.8], [800, 0.7, T * 0.5, 0.35]], 0.04), 0, 0.22);
    return fade(norm(x, 0.97), 0, 0.3);
  };
}
B.land_hard = slam(false); B.quake = slam(false); B.quake_big = slam(true);
// the Vanguard's suit: a burst from the thrusters, not a whistle
B.dash = (r) => { const x = buf(0.6); mix(x, nz(r, 0.01, 'hp', 3000, 0.7, xd(0.003)), 0, 0.5); mix(x, nzs(r, 0.5, 'bp', glide(2400, 480, 0.16), 0.8, ad(0.012, 0.16)), 0, 1); mix(x, nz(r, 0.5, 'lp', 180, 0.8, ad(0.01, 0.13)), 0, 0.85); mix(x, thump(110, 50, 0.07), 0, 0.5); return finish(x, 2.4, 0.1); };
B.superjump = (r) => { const x = buf(0.8); mix(x, nzs(r, 0.6, 'bp', (t) => 300 + 2600 * Math.exp(-t / 0.12), 0.9, ad(0.006, 0.15)), 0, 1); mix(x, thump(115, 45, 0.11), 0, 0.9); mix(x, nzs(r, 0.7, 'hp', glide(1200, 4200, 0.3), 0.7, ad(0.1, 0.22)), 0.02, 0.25); mix(x, nz(r, 0.5, 'lp', 200, 0.8, ad(0.01, 0.12)), 0, 0.7); return finish(x, 2.3, 0.15); };
B.bash = (r) => {
  const x = buf(0.4);
  mix(x, thump(170, 55, 0.065), 0, 1); mix(x, nz(r, 0.15, 'lp', 900, 0.8, xd(0.03)), 0, 0.9); mix(x, nz(r, 0.08, 'bp', 1800, 1, xd(0.02)), 0, 0.5);
  mix(x, modal(x.length, [[312, 0.09, 0.6], [517, 0.07, 0.5], [893, 0.05, 0.4], [1420, 0.035, 0.3], [2210, 0.02, 0.2]], r), 0.003, 0.6);
  return finish(x, 2.4, 0.06);
};
B.gasp = (r) => { const x = buf(0.6); mix(x, nzs(r, 0.55, 'bp', glide(1400, 750, 0.2), 1.3, swell(0.12, 0.16, 1.5)), 0, 1); mix(x, nzs(r, 0.55, 'bp', glide(2700, 2100, 0.2), 3, swell(0.12, 0.14, 1.5)), 0, 0.35); return finish(x, 0, 0.1, 0.9); };
B.launch = (r) => { const x = buf(0.3); mix(x, thump(240, 90, 0.045), 0, 1); mix(x, nz(r, 0.1, 'lp', 1400, 0.8, xd(0.02)), 0, 0.9); mix(x, nzs(r, 0.2, 'hp', glide(2000, 5000, 0.1), 0.7, xd(0.05)), 0.005, 0.3); mix(x, clack(r, 0.9), 0, 0.3); return finish(x, 1.9, 0.05); };
B.throwblade = (r) => { const x = buf(0.3); mix(x, nzs(r, 0.16, 'bp', glide(900, 4400, 0.05), 2, bell(0.15, 1)), 0, 1); mix(x, modal(N(0.25), [[3100, 0.08, 0.25], [4650, 0.06, 0.15], [7300, 0.03, 0.08]], r), 0.02, 0.6); return finish(x, 1.2, 0.05); };

// ---------------------------------------------------------------------------------------------------------------------
// The Vanguard's energy shield. Coming up: a low surge and the field snapping taut. A round on it: a dull heavy slap
// with a spit of current. Going down: the field lets go. Overloaded: it bursts.
B.shield_on = (r) => {
  const x = buf(0.5);
  mix(x, shape(tone(N(0.45), (t) => 40 + 26 * (1 - Math.exp(-t / 0.1))), swell(0.09, 0.11, 1.5)), 0, 0.6);
  mix(x, nz(r, 0.02, 'hp', 2500, 0.7, xd(0.004)), 0, 0.45);
  mix(x, nzs(r, 0.4, 'bp', (t) => 480 + 1500 * (1 - Math.exp(-t / 0.07)), 3, ad(0.05, 0.1)), 0, 0.5);
  mix(x, shape(bq(osc(N(0.45), 'saw', () => 110), 'lp', 900, 0.7), ad(0.04, 0.12)), 0, 0.35);
  crackle(x, r, 6, 0.01, 0.2, 0.25);
  return finish(x, 1.9, 0.08);
};
B.shield_off = (r) => { const x = buf(0.35); mix(x, nzs(r, 0.3, 'bp', glide(1900, 300, 0.06), 3, xd(0.07)), 0, 0.55); mix(x, thump(72, 40, 0.055), 0, 0.8); mix(x, nz(r, 0.01, 'hp', 3000, 0.7, xd(0.002)), 0, 0.3); return finish(x, 1.6, 0.06); };
B.shield_break = (r) => {
  const x = buf(1.3), d = buf(0.8);
  mix(d, thump(112, 38, 0.2, 0.8), 0, 1); mix(d, nzs(r, 0.6, 'lp', glide(3200, 200, 0.06), 0.7, xd(0.12)), 0, 1); mix(d, nz(r, 0.03, 'hp', 2500, 0.7, xd(0.004)), 0, 0.6);
  mix(x, sat(norm(d), 2.6));
  const parts = []; for (let i = 0; i < 9; i++) parts.push([760 + r() * 3600, 0.03 + r() * 0.09, 0.3 + r() * 0.5]);
  mix(x, norm(modal(N(0.6), parts, r)), 0.004, 0.3); crackle(x, r, 26, 0.02, 0.6, 0.4);
  mix(x, tail(x.length, r, [[140, 0.7, 0.9, 1], [600, 0.7, 0.6, 0.6], [2400, 0.7, 0.3, 0.3]], 0.03), 0, 0.14);
  return finish(x, 1.4, 0.2);
};
B.deflect = (r) => {
  const x = buf(0.38);
  mix(x, thump(135, 70, 0.04), 0, 0.9); mix(x, nzs(r, 0.2, 'bp', glide(1500 + r() * 400, 500, 0.03), 1.4, xd(0.033)), 0, 1); mix(x, nz(r, 0.01, 'hp', 3500, 0.7, xd(0.002)), 0, 0.5);
  mix(x, modal(x.length, [[196 + r() * 14, 0.1, 0.5], [294, 0.075, 0.3], [441, 0.05, 0.2]], r), 0.002, 0.5);
  crackle(x, r, 6, 0.006, 0.1, 0.4);
  return finish(x, 2.2, 0.06);
};

// ---------------------------------------------------------------------------------------------------------------------
// The other heroes
B.deny = B.ui2;
// Falcon. The beacon is a dart going in and a sonar ping through a small speaker; the piercing round charges a capacitor.
B.beacon = (r) => {
  const x = buf(0.75), p = buf(0.7);
  for (const [at, lvl] of [[0.03, 1], [0.29, 0.5]]) mix(p, shape(tone(N(0.3), () => 1460), xd(0.07)), at, lvl);
  bq(p, 'bp', 1460, 2.5); sat(norm(p), 2.5);
  mix(x, p, 0, 0.6); mix(x, nz(r, 0.05, 'lp', 900, 0.8, xd(0.01)), 0, 0.9); mix(x, clack(r, 1.4), 0.002, 0.5); mix(x, thump(120, 60, 0.03), 0, 0.5);
  return finish(x, 1.3, 0.08);
};
B.arm = (r) => {
  const x = buf(0.55), n = N(0.37), w = osc(n, 'saw', (t) => 300 + 2300 * (t / 0.37) ** 2);
  sweep(w, 'bp', (t) => 600 + 4600 * (t / 0.37) ** 2, 4); shape(w, swell(0.34, 0.012, 1.6));
  mix(x, sat(norm(w), 2), 0, 0.35); mix(x, shape(bq(osc(n, 'pulse', () => 120, 0.2), 'lp', 700, 0.7), swell(0.3, 0.03, 1)), 0, 0.3);
  crackle(x, r, 10, 0.1, 0.36, 0.3); mix(x, clack(r, 0.8, 1.3), 0.37, 1); mix(x, thump(150, 70, 0.03), 0.37, 0.5);
  return finish(x, 1.5, 0.05);
};
B.grapple = (r) => {
  const x = buf(0.95), z = nzs(r, 0.26, 'bp', glide(1500, 4600, 0.12), 6, ad(0.02, 0.13));
  for (let i = 0; i < z.length; i++) z[i] *= 0.55 + 0.45 * Math.sign(Math.sin(TWO_PI * 95 * i / SR));
  mix(x, B.launch(r), 0, 0.9); mix(x, z, 0.01, 0.6);
  mix(x, modal(N(0.3), [[820, 0.05, 1], [1370, 0.04, 0.7], [2290, 0.03, 0.5], [3410, 0.02, 0.3]], r), 0.22, 0.8); mix(x, nz(r, 0.03, 'bp', 2400, 1.2, xd(0.005)), 0.22, 0.6);
  const w = shape(bq(osc(N(0.55), 'saw', (t) => 140 + 130 * Math.min(1, t / 0.3)), 'lp', 1200, 0.8), bell(0.55, 0.5)); mix(x, w, 0.27, 0.22);
  grains(x, r, 16, (q) => 0.28 + q() * 0.5, (i, q) => clack(q, 1.6 + q() * 0.4, 0.6), () => 0.16);
  return finish(x, 1.5, 0.1);
};
// Ravager. Voices are a sawtooth with a rough throat pushed through mouth-shaped filters; the lower one is the beast.
function roar(beast) {
  return (r) => {
    const len = 1.15, n = N(len), f0 = beast ? 78 : 128, x = buf(len + 0.25);
    let wob = 0; const src = osc(n, 'saw', (t) => { wob += (r() - 0.5) * 0.06 - wob * 0.02; return f0 * (1.22 - 0.5 * t / len + 0.1 * Math.sin(t * 31)) * (1 + wob); });
    const br = bq(noise(n, r), 'bp', beast ? 700 : 1100, 0.8);
    for (let i = 0; i < n; i++) { const t = i / SR; src[i] = (src[i] * (0.62 + 0.38 * Math.sin(TWO_PI * (beast ? 27 : 41) * t)) + br[i] * 1.6) * Math.min(1, t / 0.07) * Math.min(1, (len - t) / 0.3); }
    const fm = beast ? [[330, 1], [780, 0.8], [2000, 0.3]] : [[620, 1], [1150, 0.8], [2600, 0.35]];
    for (const [hz, lvl] of fm) mix(x, norm(bq(copy(src), 'bp', hz, 4)), 0, lvl);
    mix(x, norm(bq(copy(src), 'lp', beast ? 180 : 260, 0.7)), 0, 0.6);
    sat(norm(x), 3.2);
    mix(x, tail(x.length, r, [[200, 0.7, 0.9, 1], [700, 0.7, 0.7, 0.8], [1800, 0.7, 0.4, 0.4]], 0.08), 0.05, 0.1);
    return finish(x, 0, 0.2);
  };
}
B.roar = roar(false); B.roar_beast = roar(true);
B.pounce = (r) => { const x = buf(0.5); mix(x, nzs(r, 0.4, 'bp', glide(400, 1900, 0.12), 1.2, bell(0.36, 1)), 0, 1); mix(x, thump(110, 50, 0.06), 0, 0.6); mix(x, nz(r, 0.1, 'lp', 400, 0.8, xd(0.03)), 0, 0.5); return finish(x, 1.5, 0.08); };
function transform(on) {
  return (r) => {
    const x = buf(1.0), g = roar(true)(r);
    mix(x, on ? g : reverse(copy(g, 0, N(0.6))), 0, 0.5);
    grains(x, r, 18, (q) => 0.03 + q() * 0.55, (i, q) => nz(q, 0.03, 'bp', 1100 + q() * 1700, 3.5, xd(0.003 + q() * 0.004)), () => 0.55);     // bones and plates
    mix(x, thump(on ? 80 : 110, 32, 0.22, 0.5), on ? 0.5 : 0, 1); mix(x, nz(r, 0.3, 'lp', 300, 0.8, xd(0.08)), on ? 0.5 : 0, 0.7);
    return finish(x, 2.2, 0.15);
  };
}
B.transform_on = transform(true); B.transform_off = transform(false);
B.claw = (r) => { const x = buf(0.2); mix(x, nzs(r, 0.17, 'bp', glide(1100, 5600, 0.04), 2, bell(0.16, 1)), 0.03, 1); return finish(x, 1.2, 0.03); };
B.claw_heavy = (r) => { const x = buf(0.36); mix(x, nzs(r, 0.26, 'bp', glide(650, 3900, 0.07), 2, bell(0.25, 1)), 0.03, 1); mix(x, nzs(r, 0.24, 'bp', glide(420, 2500, 0.07), 2, bell(0.22, 1)), 0.08, 0.6); mix(x, nz(r, 0.2, 'lp', 250, 0.8, bell(0.2, 1)), 0.05, 0.4); return finish(x, 1.4, 0.04); };
function clawhit(heavy, metal) {
  return (r) => {
    const x = buf(0.5);
    mix(x, thump(heavy ? 135 : 170, 50, heavy ? 0.08 : 0.055), 0.1, 1); mix(x, nz(r, 0.12, 'lp', 1600, 0.8, xd(0.03)), 0.1, 0.9); mix(x, nz(r, 0.08, 'bp', 2800, 1, xd(0.02)), 0.105, 0.4);
    if (metal) mix(x, modal(N(0.35), [[402, 0.12, 0.8], [671, 0.09, 0.6], [1130, 0.06, 0.5], [1890, 0.04, 0.35], [2950, 0.025, 0.2]], r), 0.1, 0.7);
    return finish(x, 2.2, 0.06);
  };
}
B.clawhit = clawhit(false, false); B.clawhit_heavy = clawhit(true, false); B.clawhit_metal = clawhit(false, true); B.clawhit_heavy_metal = clawhit(true, true);
// Vulcan. A rocket motor is a rasp, not a whoosh: noise chopped at the motor's own rate, a kick when it lights.
function rocket(k) {       // k 1: shoulder rocket, 0.7: the smaller barrage missiles
  return (r) => {
    const len = 1.1 * k, x = buf(len + 0.5), d = buf(len), z = sweep(noise(N(len), r), 'lp', (t) => 700 / k + 3000 * Math.exp(-t / (0.25 * k)), 0.7);
    for (let i = 0; i < z.length; i++) { const t = i / SR; z[i] *= (0.6 + 0.4 * Math.sign(Math.sin(TWO_PI * 68 / k * t + Math.sin(t * 190)))) * Math.min(1, t / 0.015) * Math.exp(-t / (0.33 * k)); }
    mix(d, norm(z), 0, 1); mix(d, nz(r, 0.03, 'hp', 1500, 0.7, xd(0.006)), 0, 0.7); mix(d, thump(125 / k, 48, 0.13 * k), 0, 0.85); mix(d, nzs(r, len, 'hp', glide(1500, 5200, 0.3), 0.7, ad(0.05, 0.3 * k)), 0, 0.25);
    mix(x, sat(norm(d), 2.4)); mix(x, tail(x.length, r, [[160, 0.7, 1.1, 1], [500, 0.7, 0.9, 0.7], [1500, 0.7, 0.5, 0.35]], 0.04), 0, 0.14);
    return finish(x, 0, 0.2);
  };
}
B.rocket = rocket(1); B.missile = rocket(0.7);
function barrier(on) {
  return (r) => {
    const x = buf(0.75);
    if (on) { mix(x, B.shield_on(r), 0, 1); mix(x, shape(bq(osc(N(0.6), 'pulse', () => 100, 0.15), 'bp', 700, 1), ad(0.1, 0.16)), 0.05, 0.3); mix(x, thump(90, 45, 0.09), 0.09, 0.6); }
    else { mix(x, nzs(r, 0.5, 'bp', glide(2400, 260, 0.1), 2.5, xd(0.12)), 0, 0.6); mix(x, shape(bq(osc(N(0.5), 'saw', glide(160, 45, 0.12)), 'lp', 700, 0.7), xd(0.14)), 0, 0.5); mix(x, thump(80, 38, 0.08), 0, 0.7); crackle(x, r, 18, 0.01, 0.5, 0.45); }
    return finish(x, 1.9, 0.1);
  };
}
B.barrier_on = barrier(true); B.barrier_off = barrier(false);
// Forge. Things that are bolted together, welded and shorted out.
B.build = (r) => {
  const x = buf(0.78), w = bq(osc(N(0.56), 'saw', (t) => 170 + 110 * Math.min(1, t / 0.2) + 14 * Math.sin(t * 60)), 'lp', 1500, 0.9);
  mix(x, shape(w, bell(0.56, 0.4)), 0, 0.25); mix(x, nz(r, 0.56, 'bp', 2600, 1.5, bell(0.56, 0.4)), 0, 0.1);
  for (let i = 0; i < 6; i++) mix(x, clack(r, 1.1 + i * 0.07, 0.8), 0.03 + i * 0.088, 0.55);
  mix(x, clack(r, 0.7, 1.5), 0.57, 1); mix(x, thump(150, 62, 0.04), 0.57, 0.7);
  return finish(x, 1.7, 0.08);
};
B.emp = (r) => {
  const x = buf(1.3), d = buf(0.8), z = sweep(noise(N(0.6), r), 'bp', glide(4400, 300, 0.12), 2.5);
  for (let i = 0; i < z.length; i++) { const t = i / SR; z[i] *= (0.5 + 0.5 * Math.sign(Math.sin(TWO_PI * 120 * t))) * Math.exp(-t / 0.15); }
  mix(d, norm(z), 0, 1); mix(d, nz(r, 0.02, 'hp', 2000, 0.7, xd(0.004)), 0, 0.8); mix(d, thump(95, 40, 0.2, 0.8), 0, 0.9);
  mix(d, shape(bq(osc(N(0.7), 'saw', glide(900, 70, 0.2)), 'lp', 1400, 0.8), xd(0.22)), 0.02, 0.25);
  mix(x, sat(norm(d), 2.6)); crackle(x, r, 34, 0.05, 0.85, 0.4);
  mix(x, tail(x.length, r, [[150, 0.7, 1.0, 1], [700, 0.7, 0.7, 0.6], [2600, 0.7, 0.35, 0.3]], 0.03), 0, 0.14);
  return finish(x, 1.3, 0.2);
};
B.zap = (r) => { const x = buf(0.12), z = nz(r, 0.08, 'bp', 3000, 4, xd(0.014)); for (let i = 0; i < z.length; i++) z[i] *= 0.5 + 0.5 * Math.sign(Math.sin(TWO_PI * 100 * i / SR)); mix(x, z, 0, 0.7); crackle(x, r, 5, 0, 0.06, 1); return finish(x, 1.5, 0.02); };
B.silenced = (r) => { const x = buf(0.7); mix(x, shape(bq(osc(N(0.6), 'saw', glide(230, 48, 0.15)), 'lp', 700, 0.8), xd(0.2)), 0, 0.6); mix(x, nz(r, 0.4, 'bp', 2500, 1.5, xd(0.1)), 0, 0.3); crackle(x, r, 22, 0, 0.45, 0.5); mix(x, thump(90, 42, 0.07), 0, 0.6); return finish(x, 2, 0.1); };
B.repair = (r) => {
  const x = buf(0.5);
  mix(x, modal(x.length, [[640, 0.12, 1], [1012, 0.09, 0.7], [1690, 0.06, 0.5], [2480, 0.04, 0.35], [3920, 0.025, 0.2]], r)); mix(x, nz(r, 0.02, 'hp', 3000, 0.7, xd(0.003)), 0, 0.7); mix(x, thump(160, 80, 0.03), 0, 0.5);
  for (const at of [0.13, 0.19, 0.25]) mix(x, clack(r, 1.7, 0.6), at, 0.35);
  mix(x, nz(r, 0.2, 'hp', 5000, 0.7, ad(0.02, 0.07)), 0.03, 0.1);
  return finish(x, 1.6, 0.06);
};
B.pop = (r) => {
  const x = buf(1.2), d = buf(0.6);
  mix(d, nz(r, 0.03, 'hp', 1800, 0.7, xd(0.005)), 0, 0.8); mix(d, nzs(r, 0.5, 'lp', glide(2600, 200, 0.05), 0.7, xd(0.1)), 0, 1); mix(d, thump(170, 50, 0.1), 0, 0.9);
  mix(x, sat(norm(d), 2.4)); crackle(x, r, 16, 0.02, 0.5, 0.35);
  grains(x, r, 5, (q) => 0.1 + q() * 0.5, (i, q) => { const f = 500 + q() * 1500; return modal(N(0.2), [[f, 0.04, 1], [f * 1.63, 0.03, 0.6], [f * 2.71, 0.02, 0.4]], q); }, () => 0.3);
  mix(x, tail(x.length, r, [[180, 0.7, 0.9, 1], [700, 0.7, 0.6, 0.6]], 0.03), 0, 0.14);
  return finish(x, 1.3, 0.2);
};
/** four small motors that never quite agree: `sec` seconds of a quadcopter */
function quad(r, sec) {
  const n = N(sec), x = new Float32Array(n);
  [196, 205, 213, 222].forEach((hz, i) => { const o = osc(n, 'pulse', () => hz, 0.3, r()); for (let k = 0; k < n; k++) o[k] *= 1 + 0.3 * Math.sin(TWO_PI * (3 + i) * k / SR); mix(x, o, 0, 0.25); });
  bq(x, 'hp', 150, 0.7); bq(x, 'pk', 2500, 1, 6); bq(x, 'lp', 6000, 0.7); mix(x, gain(bq(noise(n, r), 'bp', 4000, 1), 0.05));
  return sat(norm(x), 1.5);
}
B.buzz = (r) => fade(gain(quad(r, 0.32), 0.9), 0.04, 0.05);
// Phantom. Quiet things: a field folding around a body, air filling the place somebody just left.
function cloak(on) { return (r) => { const x = buf(0.36); mix(x, nzs(r, 0.32, 'bp', on ? glide(3000, 600, 0.12) : glide(600, 3000, 0.12), 5, bell(0.3, 1)), 0, 0.6); mix(x, shape(tone(N(0.3), () => 88), bell(0.3, 1)), 0, 0.3); crackle(x, r, 4, 0.02, 0.2, 0.12); return finish(x, 1.3, 0.05, 0.8); }; }
B.cloak_on = cloak(true); B.cloak_off = cloak(false);
B.blink = (r) => { const x = buf(0.38); mix(x, reverse(nz(r, 0.08, 'lp', 2000, 0.7, xd(0.025))), 0, 0.5); mix(x, nz(r, 0.02, 'hp', 2500, 0.7, xd(0.003)), 0.08, 0.8); mix(x, thump(140, 50, 0.06), 0.08, 1); mix(x, nzs(r, 0.25, 'bp', glide(2500, 700, 0.06), 1.4, xd(0.07)), 0.082, 0.5); return finish(x, 1.9, 0.06); };
B.markhit = (r) => { const x = buf(0.3); mix(x, nz(r, 0.08, 'lp', 1200, 0.8, xd(0.02)), 0, 1); mix(x, thump(160, 70, 0.035), 0, 0.7); mix(x, modal(x.length, [[1900, 0.05, 0.6], [2850, 0.04, 0.4], [4400, 0.025, 0.25]], r), 0.002, 0.6); return finish(x, 1.7, 0.05); };

// ---------------------------------------------------------------------------------------------------------------------
// Air raid (game/airstrike.js): a bomb coming down, and the steady note of the all-clear
B.bombfall = (r) => {       // 1.3 s, the bomb lands at the end of it: play at rate = 1.3 / seconds to impact
  const len = 1.3, n = N(len), x = osc(n, 'pulse', (t) => 1500 - 900 * (t / len) ** 1.4, 0.35), w = sweep(noise(n, r), 'bp', (t) => 3000 - 1900 * (t / len) ** 1.4, 6);
  for (let i = 0; i < n; i++) { const t = i / SR; x[i] = (x[i] * 0.25 * (1 + 0.25 * Math.sin(TWO_PI * 23 * t)) + w[i] * 3) * (t / len) ** 2.2; }
  return fade(norm(bq(bq(x, 'lp', 2600, 0.7), 'hp', 300, 0.7), 0.9), 0, 0.02);
};
B.allclear = (r) => {       // a hand siren held on one note and left to run down
  const len = 3.2, n = N(len), x = new Float32Array(n);
  const f = (t) => (t < 0.5 ? 300 + 190 * (t / 0.5) : t < 2 ? 490 : 490 - 260 * ((t - 2) / 1.2) ** 1.5);
  mix(x, osc(n, 'saw', f), 0, 0.6); mix(x, osc(n, 'pulse', (t) => f(t) * 1.26, 0.4), 0, 0.3);
  bq(bq(x, 'lp', 1300, 0.9), 'hp', 250, 0.7); shape(x, (t) => Math.min(1, t / 0.4) * Math.min(1, (len - t) / 1.1));
  mix(x, tail(n, r, [[450, 1, 1.2, 1]], 0.3), 0, 0.05);
  return norm(x, 0.8);
};

// ---------------------------------------------------------------------------------------------------------------------
// Loops. Every pitched part has a whole number of cycles in the loop; the noise is folded over its own end.
L.shield = (r) => {       // 4 s: mains hum, a transformer's rasp and a restless field
  const sec = 4, n = N(sec + 0.3), x = new Float32Array(n), fld = bq(noise(n, r), 'bp', 1700, 2.5);
  mix(x, bq(osc(n, 'saw', () => 55), 'lp', 220, 0.7), 0, 0.5);
  for (let i = 0; i < n; i++) { const t = i / SR; x[i] += 0.25 * Math.sin(TWO_PI * 110 * t) * (1 + 0.25 * Math.sin(TWO_PI * 0.5 * t)) + fld[i] * 0.55 * (0.55 + 0.45 * Math.sin(TWO_PI * 7 * t)) * (0.7 + 0.3 * Math.sin(TWO_PI * 0.75 * t)); }
  mix(x, bq(osc(n, 'pulse', () => 100, 0.12), 'bp', 800, 1), 0, 0.12); mix(x, bq(noise(n, r), 'bp', 5200, 1.5), 0, 0.03);
  crackle(x, r, 10, 0.2, sec - 0.2, 0.12);
  return norm(sat(norm(loopify(x, 0.3)), 1.3), 0.9);
};
L.tank = (r) => {         // 2 s: a big diesel. 24 firings a second in a pattern of six, so it lopes instead of buzzing
  const sec = 2, n = N(sec + 0.15), x = new Float32Array(n), amp = [1, 0.62, 0.85, 0.55, 0.92, 0.7], cl = bq(noise(n, r), 'bp', 1300, 1);
  for (let k = 0; k * (SR / 24) < n; k++) { const at = k / 24, a = amp[k % 6]; mix(x, nz(r, 0.06, 'lp', 260, 0.9, xd(0.016)), at, a); mix(x, shape(tone(N(0.06), () => 78), xd(0.018)), at, a * 0.6); }
  mix(x, bq(osc(n, 'saw', () => 36), 'lp', 180, 0.7), 0, 0.3);
  for (let i = 0; i < n; i++) x[i] += cl[i] * 0.35 * (0.5 + 0.5 * Math.sin(TWO_PI * 24 * i / SR)) ** 2;
  mix(x, bq(noise(n, r), 'hp', 3500, 0.7), 0, 0.012);
  return norm(sat(norm(loopify(x, 0.15)), 1.8), 0.9);
};
L.spin = (r) => {         // 1 s: the rotary gun's motor and six barrels going round
  const sec = 1, n = N(sec + 0.1), x = new Float32Array(n);
  mix(x, bq(osc(n, 'saw', () => 120), 'lp', 2200, 0.8), 0, 0.3); mix(x, bq(osc(n, 'pulse', () => 240, 0.3), 'lp', 3000, 0.8), 0, 0.1);
  for (let k = 0; k * (SR / 60) < n; k++) mix(x, nz(r, 0.012, 'bp', 2300, 2, xd(0.003)), k / 60, 0.4);
  mix(x, bq(noise(n, r), 'bp', 3000, 1), 0, 0.5);
  return norm(sat(norm(loopify(x, 0.1)), 1.4), 0.9);
};
L.drone = (r) => norm(loopify(quad(r, 1.1), 0.1), 0.9);
L.bomber = (r) => {       // 4 s: four radial engines a long way up, beating against each other
  const sec = 4, n = N(sec + 0.3), x = new Float32Array(n);
  [54, 55.25, 81.5, 83].forEach((hz, i) => mix(x, osc(n, 'saw', () => hz, 0.5, r()), 0, i < 2 ? 0.5 : 0.3));
  bq(x, 'lp', 300, 0.7); mix(x, bq(noise(n, r), 'lp', 140, 0.7), 0, 2.5); mix(x, bq(noise(n, r), 'bp', 600, 0.8), 0, 0.12);
  return norm(sat(norm(loopify(x, 0.3)), 1.6), 0.9);
};

// ---------------------------------------------------------------------------------------------------------------------
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
export const SOUNDS = Object.keys(B), LOOPS = Object.keys(L);
export const has = (name) => name in B || name in L;
/** bake take v of a sound (or a loop): the same name and take always give the same samples */
export function bake(name, v = 0) {
  const f = B[name] || L[name];
  if (!f) throw new Error(`no sound called ${name}`);
  const x = f(rng(hash(name) + v * 7919 + 1));
  if (name in B) return bq(x, 'hp', 20, 0.7);                                 // nothing below hearing, no offset
  let m = 0; for (let i = 0; i < x.length; i++) m += x[i]; m /= x.length;     // a loop must stay a loop: only take its offset out
  for (let i = 0; i < x.length; i++) x[i] -= m;
  return x;
}
