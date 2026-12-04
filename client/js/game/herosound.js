// Sounds of the five heroes that joined the Vanguard — synthesized like every other sound in the game (audio.js), on the
// same context and through the same master gain. A call with a position is heard from there; without one it is the
// player's own (dry, centred).
const SHOT = {       // own: gain of the player's own shot; ref / max / gain: how far others' shots carry
  sniper: { own: 0.95, ref: 22, max: 700, gain: 1.3 }, pierce: { own: 1.0, ref: 24, max: 700, gain: 1.35 }, shotgun: { own: 0.95, ref: 16, max: 480, gain: 1.2 },
  minigun: { own: 0.5, ref: 14, max: 520, gain: 0.8 }, smg: { own: 0.6, ref: 12, max: 420, gain: 0.9 }, pistol: { own: 0.42, ref: 4, max: 55, gain: 0.5 }, turret: { own: 0.6, ref: 12, max: 380, gain: 0.85 },
};

export class HeroSound {
  constructor(audio) { this.a = audio; this.loops = {}; }

  // where a sound is heard from: { g, pan, d } — or null when it is out of earshot
  _at(x, y, z, ref, max) { return x === undefined ? { g: 1, pan: 0, d: 0 } : this.a._spatial(x, y, z, ref, max); }
  _go(x, y, z, ref, max, gain) {
    const A = this.a;
    if (!A.ctx) return null;
    const s = this._at(x, y, z, ref, max);
    if (!s) return null;
    return { t: A.ctx.currentTime + Math.min(1.5, s.d / 343), out: A._out(s.g * gain, s.pan), far: Math.min(1, s.d / 220) };
  }

  shot(w, own, x, y, z) {
    const A = this.a, P = SHOT[w] || SHOT.smg;
    if (!A.ctx) return;
    let gain = P.own, pan = 0, delay = 0, far = 0;
    if (!own) { const s = A._spatial(x, y, z, P.ref, P.max); if (!s) return; gain = s.g * P.gain; pan = s.pan; delay = Math.min(1.5, s.d / 343); far = Math.min(1, s.d / 220); }
    const t = A.ctx.currentTime + delay, out = A._out(gain, pan), k = 0.94 + Math.random() * 0.12, near = 1 - far;
    switch (w) {
      case 'sniper': case 'pierce':
        if (far < 0.8) A._noise(out, t, 0.12, 'bandpass', 3200 * k, 700, 0.6, 1.0 * near);
        A._tone(out, t, 0.24, 'triangle', 118 * k, 36, 1.0); A._noise(out, t + 0.01, 0.95 + far * 0.6, 'lowpass', 1800 - far * 1200, 180, 0.5, 0.5 + far * 0.2, 0.012);
        if (w === 'pierce') { A._tone(out, t, 0.3, 'sawtooth', 2100, 260, 0.22 * near + 0.05); A._tone(out, t, 0.5, 'sine', 62, 30, 0.9); }
        break;
      case 'shotgun':
        if (far < 0.8) A._noise(out, t, 0.16, 'lowpass', 2600 * k, 320, 0.7, 1.0 * near);
        A._tone(out, t, 0.2, 'triangle', 104 * k, 34, 1.0); A._noise(out, t + 0.01, 0.6 + far * 0.4, 'lowpass', 1300 - far * 800, 150, 0.5, 0.5, 0.012);
        break;
      case 'minigun':
        A._noise(out, t, 0.045, 'bandpass', 2000 * k, 900, 0.8, 0.75 * (1 - far * 0.6)); A._tone(out, t, 0.05, 'square', 150 * k, 70, 0.4);
        break;
      case 'pistol':
        A._noise(out, t, 0.07, 'bandpass', 1500 * k, 480, 1.2, 0.55); A._tone(out, t, 0.05, 'sine', 240, 90, 0.22); A._noise(out, t + 0.012, 0.03, 'highpass', 5200, 3600, 1, 0.12);
        break;
      case 'turret':
        A._noise(out, t, 0.06, 'bandpass', 2300 * k, 800, 0.8, 0.8 * (1 - far * 0.5)); A._tone(out, t, 0.08, 'square', 190 * k, 78, 0.4);
        break;
      default:      // smg
        if (far < 0.75) A._noise(out, t, 0.06, 'bandpass', 3000 * k, 1200, 0.8, 0.8 * near);
        A._tone(out, t, 0.07, 'triangle', 205 * k, 68, 0.62); A._noise(out, t + 0.008, 0.2 + far * 0.3, 'lowpass', 1500 - far * 900, 260, 0.6, 0.26, 0.008);
    }
  }

  // ---- the player's own hands
  click(k = 1) { const s = this._go(undefined, 0, 0, 0, 0, 0.22 * k); if (s) this.a._tone(s.out, s.t, 0.03, 'square', 1800, 1400, 0.4); }
  deny() { const s = this._go(undefined, 0, 0, 0, 0, 0.25); if (!s) return; this.a._tone(s.out, s.t, 0.07, 'square', 230, 170, 0.4); this.a._tone(s.out, s.t + 0.09, 0.09, 'square', 190, 140, 0.4); }
  gasp() { const s = this._go(undefined, 0, 0, 0, 0, 0.4); if (s) this.a._noise(s.out, s.t, 0.4, 'bandpass', 950, 380, 0.9, 0.8, 0.12); }
  bolt() { const s = this._go(undefined, 0, 0, 0, 0, 0.42), A = this.a; if (!s) return; A._noise(s.out, s.t, 0.04, 'bandpass', 2700, 1500, 3, 0.9); A._tone(s.out, s.t + 0.01, 0.05, 'square', 330, 170, 0.3); A._noise(s.out, s.t + 0.24, 0.05, 'bandpass', 2000, 900, 2.5, 1.0); A._tone(s.out, s.t + 0.25, 0.05, 'square', 480, 230, 0.32); }
  pump() { const s = this._go(undefined, 0, 0, 0, 0, 0.48), A = this.a; if (!s) return; A._noise(s.out, s.t, 0.07, 'bandpass', 1400, 600, 2, 1.0); A._tone(s.out, s.t, 0.06, 'square', 210, 110, 0.35); A._noise(s.out, s.t + 0.17, 0.06, 'bandpass', 2300, 1100, 2.5, 1.0); A._tone(s.out, s.t + 0.17, 0.05, 'square', 300, 160, 0.3); }
  shell() { const s = this._go(undefined, 0, 0, 0, 0, 0.4), A = this.a; if (!s) return; A._noise(s.out, s.t, 0.035, 'bandpass', 1900, 1200, 4, 0.9); A._tone(s.out, s.t + 0.01, 0.05, 'square', 420, 260, 0.3); }
  launch() { const s = this._go(undefined, 0, 0, 0, 0, 0.5), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.18, 'sine', 500, 1500, 0.5, 0.01); A._noise(s.out, s.t, 0.14, 'bandpass', 1200, 3600, 1.5, 0.6, 0.01); }
  arm() { const s = this._go(undefined, 0, 0, 0, 0, 0.42), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.36, 'sawtooth', 190, 900, 0.3, 0.05); A._tone(s.out, s.t + 0.34, 0.14, 'sine', 1800, 1800, 0.5, 0.005); A._noise(s.out, s.t + 0.3, 0.05, 'bandpass', 2600, 1500, 3, 0.7); }
  lock(n) { const s = this._go(undefined, 0, 0, 0, 0, 0.3); if (!s) return; for (let i = 0; i < Math.max(1, Math.min(8, n)); i++) this.a._tone(s.out, s.t + i * 0.06, 0.045, 'square', 1500 + i * 60, 1500 + i * 60, 0.4, 0.003); }
  throwBlade() { const s = this._go(undefined, 0, 0, 0, 0, 0.45); if (s) this.a._noise(s.out, s.t, 0.14, 'bandpass', 1100, 4400, 2, 0.8, 0.03); }
  beastStep() { const s = this._go(undefined, 0, 0, 0, 0, 0.5), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.13, 'sine', 72, 34, 1.0, 0.004); A._noise(s.out, s.t, 0.1, 'lowpass', 340, 90, 0.8, 0.8, 0.004); }
  silenced() { const s = this._go(undefined, 0, 0, 0, 0, 0.4), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.45, 'sawtooth', 420, 90, 0.4, 0.01); A._noise(s.out, s.t, 0.3, 'bandpass', 3000, 400, 2, 0.5); }

  // ---- heard from where it happens (x undefined: the player's own)
  beacon(x, y, z) { const s = this._go(x, y, z, 14, 160, 0.55), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.5, 'sine', 1320, 1320, 0.5, 0.005); A._tone(s.out, s.t + 0.16, 0.6, 'sine', 1760, 1760, 0.4, 0.005); }
  grapple(x, y, z) { const s = this._go(x, y, z, 8, 90, 0.6), A = this.a; if (!s) return; A._noise(s.out, s.t, 0.24, 'bandpass', 1200, 5200, 1.6, 0.8, 0.02); A._tone(s.out, s.t + 0.2, 0.09, 'square', 320, 120, 0.4); A._noise(s.out, s.t + 0.22, 0.5, 'bandpass', 900, 2400, 3, 0.3, 0.05); }
  roar(x, y, z, beast) {
    const s = this._go(x, y, z, 22, 260, 1.1), A = this.a;
    if (!s) return;
    const f = beast ? 82 : 130;
    A._tone(s.out, s.t, 1.1, 'sawtooth', f * 1.5, f * 0.6, 0.8, 0.06); A._tone(s.out, s.t, 1.0, 'square', f * 0.75, f * 0.4, 0.4, 0.08);
    A._noise(s.out, s.t, 1.1, 'bandpass', beast ? 520 : 800, beast ? 240 : 380, 1.4, 0.9, 0.08); A._noise(s.out, s.t + 0.1, 0.9, 'lowpass', 1600, 300, 0.6, 0.4, 0.1);
  }
  pounce(x, y, z) { const s = this._go(x, y, z, 10, 120, 0.7), A = this.a; if (!s) return; A._noise(s.out, s.t, 0.4, 'bandpass', 420, 2600, 1.3, 0.85, 0.05); A._tone(s.out, s.t, 0.2, 'sine', 90, 180, 0.5, 0.02); }
  quake(x, y, z, big) { const s = this._go(x, y, z, 30, 420, big ? 1.3 : 1.0), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.6, 'sine', big ? 74 : 88, 26, 1.2); A._noise(s.out, s.t, 0.8, 'lowpass', 1000, 70, 0.6, 0.9); A._noise(s.out, s.t + 0.02, 0.2, 'bandpass', 1700, 500, 0.8, 0.5); }
  transform(x, y, z, on) { const s = this._go(x, y, z, 18, 200, 0.95), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.7, 'sawtooth', on ? 70 : 230, on ? 240 : 70, 0.5, 0.05); A._noise(s.out, s.t, 0.7, 'bandpass', on ? 300 : 1500, on ? 1700 : 280, 1.2, 0.7, 0.08); A._tone(s.out, s.t + (on ? 0.5 : 0), 0.35, 'sine', 60, 32, 1.0); }
  claw(heavy, own, x, y, z) { const s = this._go(own ? undefined : x, y, z, 7, 70, own ? 0.5 : 0.8), A = this.a; if (!s) return; A._noise(s.out, s.t + 0.05, heavy ? 0.24 : 0.15, 'bandpass', heavy ? 700 : 1400, heavy ? 3800 : 6000, 2, 0.9, 0.05); if (heavy) A._noise(s.out, s.t + 0.09, 0.2, 'bandpass', 500, 2600, 2, 0.6, 0.05); }
  clawHit(heavy, metal) { const s = this._go(undefined, 0, 0, 0, 0, 0.7), A = this.a; if (!s) return; A._tone(s.out, s.t + 0.1, 0.14, 'sine', heavy ? 130 : 170, 48, 0.9); A._noise(s.out, s.t + 0.1, 0.1, 'lowpass', 1800, 420, 1, 0.8); if (metal) A._tone(s.out, s.t + 0.1, 0.2, 'square', 1500, 700, 0.25); }
  rocket(own, x, y, z) { const s = this._go(own ? undefined : x, y, z, 26, 520, own ? 0.75 : 1.1), A = this.a; if (!s) return; A._noise(s.out, s.t, 0.6, 'bandpass', 600, 3200, 1.0, 0.9, 0.03); A._tone(s.out, s.t, 0.4, 'sawtooth', 90, 220, 0.4, 0.03); A._tone(s.out, s.t, 0.12, 'sine', 110, 40, 0.9); }
  missile(x, y, z) { const s = this._go(x, y, z, 22, 420, 0.8), A = this.a; if (!s) return; A._noise(s.out, s.t, 0.45, 'bandpass', 800, 3000, 1.2, 0.8, 0.03); A._tone(s.out, s.t, 0.3, 'sawtooth', 140, 320, 0.25, 0.03); }
  barrier(x, y, z, on) { const s = this._go(x, y, z, 14, 160, 0.7), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.4, 'sine', on ? 200 : 620, on ? 620 : 160, 0.6, 0.03); A._tone(s.out, s.t, 0.4, 'sawtooth', on ? 100 : 310, on ? 310 : 80, 0.18, 0.03); if (!on) A._noise(s.out, s.t, 0.35, 'highpass', 5200, 2400, 1, 0.5); }
  barrierHit(x, y, z) { const s = this._go(x, y, z, 8, 90, 0.5), A = this.a; if (!s) return; const f = 800 + Math.random() * 500; A._tone(s.out, s.t, 0.12, 'sine', f, f * 0.55, 0.5); A._noise(s.out, s.t, 0.04, 'highpass', 6000, 4200, 1, 0.4); }
  build(x, y, z) { const s = this._go(x, y, z, 10, 110, 0.6), A = this.a; if (!s) return; for (let i = 0; i < 6; i++) A._noise(s.out, s.t + i * 0.09, 0.03, 'bandpass', 2400 + i * 180, 1500, 4, 0.8); A._tone(s.out, s.t, 0.6, 'sawtooth', 110, 260, 0.2, 0.05); A._tone(s.out, s.t + 0.56, 0.12, 'triangle', 990, 990, 0.4, 0.005); }
  emp(x, y, z) { const s = this._go(x, y, z, 32, 380, 1.1), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.55, 'sine', 2600, 110, 0.6); A._noise(s.out, s.t, 0.55, 'bandpass', 4200, 300, 1.5, 0.8); A._tone(s.out, s.t, 0.35, 'square', 58, 44, 0.6); for (let i = 0; i < 5; i++) A._noise(s.out, s.t + 0.15 + Math.random() * 0.6, 0.03, 'highpass', 6500, 5000, 2, 0.4); }
  zap(x, y, z) { const s = this._go(x, y, z, 9, 80, 0.35), A = this.a; if (s) A._noise(s.out, s.t, 0.04, 'highpass', 6200, 4200, 2, 0.6); }
  repair(x, y, z) { const s = this._go(x, y, z, 9, 90, 0.6), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.2, 'square', 1250, 900, 0.3); A._noise(s.out, s.t, 0.05, 'bandpass', 3200, 1800, 3, 0.9); A._tone(s.out, s.t + 0.07, 0.3, 'triangle', 880, 880, 0.3, 0.005); A._tone(s.out, s.t + 0.15, 0.3, 'triangle', 1320, 1320, 0.25, 0.005); }
  cloak(on, x, y, z) { const s = this._go(x, y, z, 6, 45, x === undefined ? 0.5 : 0.35), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.32, 'sine', on ? 950 : 300, on ? 280 : 950, 0.45, 0.02); A._noise(s.out, s.t, 0.3, 'highpass', on ? 6500 : 3000, on ? 2500 : 6500, 1, 0.3, 0.03); }
  blink(x, y, z) { const s = this._go(x, y, z, 9, 100, 0.6), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.16, 'sine', 1500, 380, 0.5); A._noise(s.out, s.t, 0.13, 'bandpass', 3200, 800, 1.4, 0.7); }
  markHit(x, y, z) { const s = this._go(x, y, z, 9, 100, 0.55), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.22, 'triangle', 1250, 620, 0.5); A._noise(s.out, s.t, 0.05, 'bandpass', 3600, 2000, 3, 0.6); }
  pop(x, y, z) { const s = this._go(x, y, z, 16, 240, 0.9), A = this.a; if (!s) return; A._noise(s.out, s.t, 0.3, 'lowpass', 1500, 180, 0.7, 0.9); A._tone(s.out, s.t, 0.25, 'sine', 150, 40, 0.9); for (let i = 0; i < 3; i++) A._noise(s.out, s.t + 0.05 + Math.random() * 0.25, 0.03, 'highpass', 6000, 4500, 2, 0.4); }
  buzz(x, y, z) { const s = this._go(x, y, z, 7, 70, 0.4), A = this.a; if (!s) return; A._tone(s.out, s.t, 0.3, 'sawtooth', 178, 186, 0.28, 0.05); A._tone(s.out, s.t, 0.3, 'square', 356, 370, 0.07, 0.05); }

  /** continuous sounds of the player's own: 'spin' (rotary gun, level 0..1 = how fast) and 'drone' (level 0 / 1, pitch) */
  loop(name, level, pitch = 1) {
    const A = this.a;
    if (!A.ctx) return;
    let L = this.loops[name];
    if (!L) {
      if (!(level > 0)) return;
      const c = A.ctx, g = c.createGain(); g.gain.value = 0; g.connect(A.master);
      L = this.loops[name] = { g, osc: [], base: [] };
      const mk = (type, f, lvl) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; const og = c.createGain(); og.gain.value = lvl; o.connect(og); og.connect(g); o.start(); L.osc.push(o); L.base.push(f); };
      if (name === 'spin') {
        mk('sawtooth', 96, 0.34); mk('square', 192, 0.1); mk('sine', 48, 0.3);
        const s = c.createBufferSource(); s.buffer = A.noise; s.loop = true; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2100; f.Q.value = 1.5; const ng = c.createGain(); ng.gain.value = 0.22; s.connect(f); f.connect(ng); ng.connect(g); s.start();
      } else { mk('sawtooth', 176, 0.3); mk('sawtooth', 183, 0.26); mk('square', 352, 0.07); }
    }
    const t = A.ctx.currentTime, k = name === 'spin' ? (0.4 + level * 0.8) * pitch : pitch;
    L.g.gain.setTargetAtTime(level > 0 ? (name === 'spin' ? 0.04 + level * 0.17 : 0.13 * level) : 0, t, 0.05);
    L.osc.forEach((o, i) => o.frequency.setTargetAtTime(L.base[i] * k, t, 0.06));
  }
  stopAll() { for (const k in this.loops) this.loop(k, 0); }
}
