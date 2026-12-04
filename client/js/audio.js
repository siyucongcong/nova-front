// Sound. Gunfire is real: recordings of actual firearms in client/assets/sfx (built by tools/sfx/build-guns.mjs from the
// CC0 Free Firearm Sound Library), a close and a distant perspective of each weapon. Everything else is baked once from
// the recipes in sfx/bank.js into ordinary buffers. At run time a sound is a buffer, a level, a pan, a low-pass that
// closes with distance and a send to one shared reverb, so far-off fights are dull thumps with a long tail and a shot
// from your own hands is dry, wide and loud.
//
// To change how something sounds, edit its recipe in sfx/bank.js (or the weapon table in tools/sfx/build-guns.mjs and
// rebuild); to change how loud or how far it carries, edit the call here. `node tools/sfx/render.mjs` writes every
// baked sound to a .wav file.
import { SR, outdoorIR } from './sfx/dsp.js';
import { bake, has, VARIANTS, SOUNDS, LOOPS } from './sfx/bank.js';

// recordings: name -> number of takes (files name0.flac, name1.flac ...). _n close (stereo), _f distant (mono)
const FILES = { rifle_n: 2, rifle_f: 2, heavy_n: 3, heavy_f: 2, sniper_n: 3, sniper_f: 2, pierce_n: 1, pierce_f: 1, shotgun_n: 2, shotgun_f: 2, minigun_n: 4, minigun_f: 2, smg_n: 3, smg_f: 2, turret_n: 3, turret_f: 2, pistol_n: 3, cannon_n: 2, cannon_f: 1 };
// own: level of the player's own shot. ref / max / gain: how far other people's shots carry (see _spatial)
const GUNS = {
  rifle: { own: 0.8, ref: 14, max: 520, gain: 1.1 }, heavy: { own: 0.85, ref: 16, max: 560, gain: 1.15 }, cannon: { own: 1, ref: 40, max: 900, gain: 1.3 },
  sniper: { own: 0.95, ref: 22, max: 700, gain: 1.3 }, pierce: { own: 1, ref: 24, max: 700, gain: 1.35 }, shotgun: { own: 0.95, ref: 16, max: 480, gain: 1.2 },
  minigun: { own: 0.5, ref: 14, max: 520, gain: 0.8 }, smg: { own: 0.6, ref: 12, max: 420, gain: 0.9 }, pistol: { own: 0.45, ref: 4, max: 55, gain: 0.5 }, turret: { own: 0.6, ref: 12, max: 380, gain: 0.85 },
};
// baked in the background after the first click, most urgent first, so nothing has to be baked in the middle of a fight
const WARM = ['ui0', 'ui1', 'hit', 'hit_head', 'hit_kill', 'kill1', 'kill_head', 'hurt', 'step', 'impact_dirt', 'impact_metal', 'whiz', 'reload0', 'reload1', 'reload2', 'dry', 'jump', 'land', 'boom1_n', 'boom0_n', 'boom2_n', 'boom2_f', 'boom1_f', 'boom0_f'];
const smooth = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
/** air swallows the top of a sound first: low-pass for a source d metres away (0: none) */
const airLp = (d) => (d < 20 ? 0 : 700 + 17000 * Math.exp(-d / 85));

// A file store may put an ID3 tag in front of a recording (the project's file store stamps one on every audio file).
// Chromium skips it; other decoders may not, so it is cut off here: 10 bytes of header + a 4 x 7 bit length (+ 10 for a footer).
function bare(b) {
  const u = new Uint8Array(b);
  if (u.length < 10 || u[0] !== 0x49 || u[1] !== 0x44 || u[2] !== 0x33) return b;
  return b.slice(10 + ((u[6] & 127) << 21 | (u[7] & 127) << 14 | (u[8] & 127) << 7 | (u[9] & 127)) + (u[5] & 16 ? 10 : 0));
}

export class AudioFx {
  constructor() { this.ctx = null; this.vol = 0.7; this.lx = 0; this.ly = 0; this.lz = 0; this.lyaw = 0; this.loops = {}; this.bufs = new Map(); this.last = new Map(); this.voices = 0; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain(); this.master.gain.value = this.vol;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -11; comp.knee.value = 6; comp.ratio.value = 9; comp.attack.value = 0.002; comp.release.value = 0.14;
    this.master.connect(comp); comp.connect(c.destination);
    // one reverb for the whole battlefield: open ground between buildings
    try {
      const ir = outdoorIR(20260412), b = c.createBuffer(2, ir[0].length, SR); b.copyToChannel(ir[0], 0); b.copyToChannel(ir[1], 1);
      const rev = c.createConvolver(), wet = c.createGain(); rev.buffer = b; wet.gain.value = 0.9; rev.connect(wet); wet.connect(this.master);
      this.rev = rev;
    } catch (e) { this.rev = null; }
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;                                               // white noise for _noise (game/airstrike.js still builds a few sounds by hand)
    this._loadFiles(); this._warm();
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  listener(x, y, z, yaw) { this.lx = x; this.ly = y; this.lz = z; this.lyaw = yaw; }

  // ---- buffers
  _loadFiles() {
    const c = this.ctx, get = (f) => fetch(`/assets/sfx/${f}.flac`).then((r) => { if (!r.ok) throw new Error(f); return r.arrayBuffer(); }).then((b) => c.decodeAudioData(bare(b)));
    for (const [name, n] of Object.entries(FILES)) Promise.all(Array.from({ length: n }, (_, v) => get(name + v))).then((a) => this.bufs.set(name, a)).catch(() => {});   // a missing file: the baked stand-in stays
  }
  _warm() {
    const todo = [...WARM, ...SOUNDS.filter((n) => !WARM.includes(n) && !(n in FILES)), ...LOOPS];
    const step = () => { const n = todo.shift(); if (n === undefined || !this.ctx) return; this._bufs(n); setTimeout(step, 25); };
    setTimeout(step, 300);
  }
  /** all takes of a sound, baked now if nobody needed it before */
  _bufs(name) {
    let a = this.bufs.get(name);
    if (!a) {
      a = [];
      for (let v = 0; v < (VARIANTS[name] || 1); v++) { const x = bake(name, v), b = this.ctx.createBuffer(1, x.length, SR); b.copyToChannel(x, 0); a.push(b); }
      this.bufs.set(name, a);
    }
    return a;
  }

  // distance attenuation + stereo pan for a world position; returns null if inaudible
  _spatial(x, y, z, ref, max) {
    const dx = x - this.lx, dz = z - this.lz, d = Math.hypot(dx, y - this.ly, dz);
    if (d > max) return null;
    const g = Math.min(1, ref / (ref + d)) * (1 - d / max);
    const rx = Math.cos(this.lyaw), rz = -Math.sin(this.lyaw); // camera right vector
    return { g, pan: d < 0.5 ? 0 : Math.max(-1, Math.min(1, ((dx * rx + dz * rz) / d) * 0.85)), d };
  }

  /**
   * Play a sound of the bank or a recording. gain; pan -1..1; when: seconds from now; rate: speed; jitter: random spread
   * of the speed, so no two are alike; lp: low-pass in Hz; send: how much goes to the reverb; dur: cut after so many seconds.
   */
  play(name, { gain = 1, pan = 0, when = 0, rate = 1, jitter = 0.03, lp = 0, send = 0, dur = 0 } = {}) {
    const c = this.ctx;
    if (!c || !(gain > 0.002) || this.voices > 110) return;
    const a = this._bufs(name), last = this.last.get(name) || 0, i = a.length > 1 ? (last + 1 + ((Math.random() * (a.length - 1)) | 0)) % a.length : 0;
    this.last.set(name, i);
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = a[i]; s.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter); g.gain.value = gain;
    if (lp > 0 && lp < 17000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.5; s.connect(f); f.connect(g); } else s.connect(g);
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.master); } else g.connect(this.master);
    if (send > 0 && this.rev) { const w = c.createGain(); w.gain.value = send; g.connect(w); w.connect(this.rev); }
    this.voices++; s.onended = () => { this.voices--; };
    if (dur > 0) s.start(c.currentTime + when, 0, dur); else s.start(c.currentTime + when);
  }
  /** the same from a place in the world (x undefined: the player's own, dry and centred). ref / max as _spatial */
  at(name, x, y, z, ref, max, gain = 1, o = {}) {
    if (!this.ctx) return;
    if (x === undefined) { this.play(name, { gain, ...o }); return; }
    const s = this._spatial(x, y, z, ref, max);
    if (s) this.play(name, { gain: s.g * gain, pan: s.pan, when: Math.min(1.5, s.d / 343), lp: airLp(s.d), send: 0.08 + Math.min(0.4, s.d / 250), ...o });
  }
  /** a shot of weapon k (a key of GUNS). Close by it is the close recording; with distance the down-range one takes over */
  gun(k, own, x, y, z) {
    const P = GUNS[k] || GUNS.smg;
    if (!this.ctx) return;
    if (!GUNS[k]) k = 'smg';
    if (own) { this.play(k + '_n', { gain: P.own, send: 0.1, jitter: 0.025 }); return; }
    const s = this._spatial(x, y, z, P.ref, P.max);
    if (!s) return;
    const g = s.g * P.gain;
    if ((this.voices > 40 && g < 0.12) || this.voices > 76) return;       // a big fight a long way off: let the quiet ones go
    const f = (k + '_f') in FILES || has(k + '_f') ? smooth((s.d - 35) / 110) : 0, when = Math.min(1.5, s.d / 343), lp = airLp(s.d), send = 0.1 + Math.min(0.35, s.d / 300), dur = g < 0.1 ? 0.8 : 0;
    if (f < 0.88) this.play(k + '_n', { gain: g * (f < 0.12 ? 1 : 1 - f), pan: s.pan, when, lp, send, dur });
    if (f > 0.12) this.play(k + '_f', { gain: g * (f > 0.88 ? 1 : f) * 1.5, pan: s.pan, when, lp: lp * 1.6, send, dur });
  }

  shot(own, x, y, z, heavy = false) { this.gun(heavy ? 'heavy' : 'rifle', own, x, y, z); }
  cannon(own, x, y, z) { this.gun('cannon', own, x, y, z); }
  explosion(x, y, z, size = 1) {
    if (!this.ctx) return;
    const s = this._spatial(x, y, z, 50, 1100);
    if (!s) return;
    const k = 'boom' + Math.max(0, Math.min(2, Math.round(size))), f = smooth((s.d - 60) / 200), g = s.g * 1.5, when = Math.min(2.5, s.d / 343), send = 0.12 + Math.min(0.35, s.d / 400);
    if (f < 0.98) this.play(k + '_n', { gain: g * (1 - f), pan: s.pan, when, lp: airLp(s.d), send });
    if (f > 0.02) this.play(k + '_f', { gain: g * f * 1.4, pan: s.pan, when, send });
  }
  glass(x, y, z) { this.at('glass', x, y, z, 7, 90, 0.9); }
  woodBreak(x, y, z, k = 1) { this.at('wood', x, y, z, 7, 90, k); }
  impact(x, y, z, metal) { this.at(metal ? 'impact_metal' : 'impact_dirt', x, y, z, 5, 55, 0.6, { when: 0 }); }
  whiz() { this.play('whiz', { gain: 0.5, pan: Math.random() * 1.6 - 0.8, jitter: 0.08 }); }
  hit(head, kill) { this.play(head ? 'hit_head' : kill ? 'hit_kill' : 'hit', { gain: 0.5 }); }
  // pan: which ear the round came from (-1 left … 1 right); k: how hard it hit (0.6 graze … 1.5 heavy)
  hurt(pan = 0, k = 1) { this.play(k > 1.1 ? 'hurt_heavy' : 'hurt', { gain: 0.5 + 0.25 * k, pan }); }
  heartbeat(k = 1) { this.play('heartbeat', { gain: 0.45 + 0.4 * k, jitter: 0 }); }
  // kill confirmed: a punch and a steel tick; each further kill of a chain adds a tick and weight (sfx/bank.js)
  kill(chain = 1, head = false) { this.play('kill' + Math.max(1, Math.min(4, chain | 0)), { gain: 0.46, jitter: 0.01 }); if (head) this.play('kill_head', { gain: 0.32, when: 0.012 }); }
  // multi-kill / streak stinger, heavier with the tier (1..4)
  streak(tier = 1) { this.play('streak' + Math.max(1, Math.min(4, tier | 0)), { gain: 0.32, jitter: 0, send: 0.2 }); }
  // announcer strip: a burst of radio traffic. 0 ally arrives, 1 enemy arrives, 2 information, 3 warning
  announce(kind = 2) { this.play('announce' + Math.max(0, Math.min(3, kind | 0)), { gain: 0.16, jitter: 0 }); }
  reload(stage) { this.play('reload' + Math.max(0, Math.min(2, stage | 0)), { gain: 0.45, pan: 0.15 }); }
  // knife: the cut through the air (own swing when no position is given) and the blade going home
  swing(x, y, z) { this.at('swing', x, y, z, 5, 40, x === undefined ? 0.5 : 1, x === undefined ? { pan: -0.2 } : {}); }
  stab(x, y, z) { this.at('stab', x, y, z, 6, 50, x === undefined ? 0.75 : 1); }
  dry() { this.play('dry', { gain: 0.3 }); }
  step(sprint) { this.play('step', { gain: sprint ? 0.24 : 0.16, pan: Math.random() * 0.3 - 0.15, jitter: 0.06 }); }
  jump(superJump) { this.play(superJump ? 'superjump' : 'jump', { gain: superJump ? 0.65 : 0.25 }); }
  land(hard) { this.play(hard ? 'land_hard' : 'land', { gain: hard ? 0.8 : 0.3, send: hard ? 0.15 : 0 }); }
  dash() { this.play('dash', { gain: 0.65 }); }
  bash(x, y, z) { this.at('bash', x, y, z, 8, 80, 1); }
  deflect(x, y, z, own) { if (own) this.play('deflect', { gain: 0.45 }); else this.at('deflect', x, y, z, 8, 90, 0.8); }
  shieldBreak() { this.play('shield_break', { gain: 0.55, send: 0.15 }); }
  ui(kind = 0) { this.play('ui' + Math.max(0, Math.min(2, kind | 0)), { gain: kind === 0 ? 0.3 : 0.35, jitter: 0.01 }); }
  levelUp() { this.play('levelup', { gain: 0.38, jitter: 0, send: 0.2 }); }

  /** a looping sound of the bank (see LOOPS there) held at a level and speed; level 0 lets it fade out */
  run(name, level, rate = 1, tc = 0.06) {
    const c = this.ctx;
    if (!c) return;
    let L = this.loops[name];
    if (!L) {
      if (!(level > 0)) return;
      const s = c.createBufferSource(), g = c.createGain(); s.buffer = this._bufs(name)[0]; s.loop = true; g.gain.value = 0; s.connect(g); g.connect(this.master); s.start();
      L = this.loops[name] = { s, g, on: false };
    }
    L.on = level > 0; L.g.gain.setTargetAtTime(Math.max(0, level), c.currentTime, tc); L.s.playbackRate.setTargetAtTime(rate, c.currentTime, 0.08);
  }
  // continuous sounds of the Vanguard and the tank — gain driven every frame. The shield also speaks when it comes up and goes down
  loop(name, on, param = 0) {
    if (!this.ctx) return;
    if (name === 'shield') {
      const was = !!(this.loops.shield && this.loops.shield.on);
      if (!!on !== was) this.play(on ? 'shield_on' : 'shield_off', { gain: on ? 0.34 : 0.3 });
      this.run('shield', on ? 0.13 : 0, 1, 0.08);
    } else this.run(name, on ? 0.28 + param * 0.22 : 0, 0.82 + param * 0.75, 0.1);
  }

  // ---- by hand (kept for game/airstrike.js): a burst of filtered noise or a gliding tone straight into the mix
  _out(gain, pan) {
    const c = this.ctx, g = c.createGain(); g.gain.value = gain;
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.master); } else g.connect(this.master);
    return g;
  }
  _noise(out, t0, dur, type, f0, f1, q, peak, attack = 0.002) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(out); s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.05);
  }
  _tone(out, t0, dur, type, f0, f1, peak, attack = 0.002) {
    const c = this.ctx, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t0 + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + dur + 0.05);
  }
}
