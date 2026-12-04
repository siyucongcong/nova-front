// Procedural WebAudio sound effects — every sound is synthesized, no files.
export class AudioFx {
  constructor() { this.ctx = null; this.vol = 0.7; this.lx = 0; this.ly = 0; this.lz = 0; this.lyaw = 0; this.loops = {}; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain(); this.master.gain.value = this.vol;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.18;
    this.master.connect(comp); comp.connect(c.destination);
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  listener(x, y, z, yaw) { this.lx = x; this.ly = y; this.lz = z; this.lyaw = yaw; }

  // distance attenuation + stereo pan for a world position; returns null if inaudible
  _spatial(x, y, z, ref, max) {
    const dx = x - this.lx, dz = z - this.lz, d = Math.hypot(dx, y - this.ly, dz);
    if (d > max) return null;
    const g = Math.min(1, ref / (ref + d)) * (1 - d / max);
    const rx = Math.cos(this.lyaw), rz = -Math.sin(this.lyaw); // camera right vector
    return { g, pan: d < 0.5 ? 0 : Math.max(-1, Math.min(1, ((dx * rx + dz * rz) / d) * 0.85)), d };
  }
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

  shot(own, x, y, z, heavy = false) {
    if (!this.ctx) return;
    let gain = 0.85, pan = 0, delay = 0, far = 0;
    if (!own) {
      const s = this._spatial(x, y, z, 14, 520);
      if (!s) return;
      gain = s.g * 1.1; pan = s.pan; delay = Math.min(1.2, s.d / 343); far = Math.min(1, s.d / 220);
    }
    const t = this.ctx.currentTime + delay, out = this._out(gain, pan), k = 0.94 + Math.random() * 0.12;
    if (far < 0.75) { this._noise(out, t, 0.09, 'bandpass', 2600 * k, 900, 0.7, 0.9 * (1 - far)); this._noise(out, t, 0.05, 'highpass', 4200, 3000, 0.5, 0.35 * (1 - far)); }
    this._tone(out, t, heavy ? 0.16 : 0.1, 'triangle', (heavy ? 130 : 170) * k, 48, 0.85);
    this._noise(out, t + 0.01, 0.34 + far * 0.5, 'lowpass', 1500 - far * 1050, 240, 0.6, 0.34 + far * 0.2, 0.01);
  }
  cannon(own, x, y, z) {
    if (!this.ctx) return;
    const s = own ? { g: 1, pan: 0, d: 0 } : this._spatial(x, y, z, 40, 900);
    if (!s) return;
    const t = this.ctx.currentTime + Math.min(2, s.d / 343), out = this._out(s.g * 1.3, s.pan);
    this._noise(out, t, 0.22, 'bandpass', 1400, 300, 0.6, 1.0); this._tone(out, t, 0.6, 'sine', 95, 28, 1.2); this._noise(out, t + 0.02, 1.4, 'lowpass', 900, 70, 0.5, 0.7, 0.02);
  }
  explosion(x, y, z, size = 1) {
    if (!this.ctx) return;
    const s = this._spatial(x, y, z, 50, 1100);
    if (!s) return;
    const t = this.ctx.currentTime + Math.min(2.5, s.d / 343), out = this._out(s.g * 1.5, s.pan), far = Math.min(1, s.d / 300);
    if (far < 0.8) this._noise(out, t, 0.14, 'bandpass', 2200, 500, 0.5, 0.9 * (1 - far));
    this._tone(out, t, 0.9, 'sine', 70 + size * 10, 24, 1.3); this._noise(out, t + 0.01, 1.7 + size * 0.5, 'lowpass', 1100 - far * 700, 55, 0.4, 0.95, 0.015);
    this._noise(out, t + 0.25, 1.4, 'bandpass', 500, 180, 1.2, 0.2, 0.2);
  }
  glass(x, y, z) {
    if (!this.ctx) return;
    const s = this._spatial(x, y, z, 7, 90); if (!s) return;
    const t = this.ctx.currentTime, out = this._out(s.g * 0.9, s.pan);
    this._noise(out, t, 0.06, 'highpass', 5200, 3200, 0.8, 0.9); this._noise(out, t + 0.03, 0.32, 'bandpass', 6400, 3800, 2.5, 0.45);
    for (let i = 0; i < 4; i++) this._tone(out, t + 0.05 + Math.random() * 0.22, 0.06, 'triangle', 3200 + Math.random() * 3800, 2600, 0.14);
  }
  woodBreak(x, y, z, k = 1) {
    if (!this.ctx) return;
    const s = this._spatial(x, y, z, 7, 90); if (!s) return;
    const t = this.ctx.currentTime, out = this._out(s.g * k, s.pan);
    this._noise(out, t, 0.09, 'lowpass', 900, 200, 0.8, 1.0); this._noise(out, t + 0.02, 0.3, 'bandpass', 1500, 500, 1.4, 0.5);
    for (let i = 0; i < 3; i++) this._tone(out, t + 0.03 + Math.random() * 0.12, 0.05, 'square', 240 + Math.random() * 260, 90, 0.22);
  }
  impact(x, y, z, metal) {
    if (!this.ctx) return;
    const s = this._spatial(x, y, z, 5, 55);
    if (!s) return;
    const t = this.ctx.currentTime, out = this._out(s.g * 0.6, s.pan);
    if (metal) { this._tone(out, t, 0.12, 'square', 1900 + Math.random() * 1400, 900, 0.25); this._noise(out, t, 0.05, 'highpass', 5000, 3000, 1, 0.4); }
    else this._noise(out, t, 0.07, 'bandpass', 900 + Math.random() * 900, 300, 1.2, 0.6);
  }
  whiz() { if (!this.ctx) return; const t = this.ctx.currentTime, out = this._out(0.5, Math.random() * 1.6 - 0.8); this._noise(out, t, 0.11, 'bandpass', 5200, 1500, 4, 0.7, 0.01); }
  hit(head, kill) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, out = this._out(0.5, 0);
    this._tone(out, t, 0.05, 'square', head ? 2300 : 1500, head ? 1900 : 1200, 0.35);
    if (kill) { this._tone(out, t + 0.07, 0.12, 'triangle', 880, 440, 0.5); this._tone(out, t + 0.07, 0.1, 'square', 2600, 2000, 0.2); }
  }
  // pan: which ear the round came from (-1 left … 1 right); k: how hard it hit (0.6 graze … 1.5 heavy)
  hurt(pan = 0, k = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, out = this._out(0.5 + 0.25 * k, pan);
    this._tone(out, t, 0.14, 'sine', 160, 55, 1.0); this._noise(out, t, 0.09, 'lowpass', 800, 200, 1, 0.7);
    this._noise(out, t, 0.045, 'bandpass', 2400, 700, 1.3, 0.8);                                   // the slap of the round itself
    if (k > 1.1) this._tone(this._out(0.06, pan), t + 0.03, 0.9, 'sine', 3100, 2900, 1, 0.02);    // ears ring after a heavy one
  }
  heartbeat(k = 1) { if (!this.ctx) return; const t = this.ctx.currentTime, out = this._out(0.45 + 0.4 * k, 0); this._tone(out, t, 0.11, 'sine', 62, 38, 1.0, 0.01); this._tone(out, t + 0.17, 0.13, 'sine', 54, 34, 0.75, 0.01); }
  // kill confirmed: a thump and a two-note chime that rings higher with every kill of a multi-kill
  kill(chain = 1, head = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, out = this._out(0.5, 0), f = 1175 * 2 ** (Math.min(chain - 1, 6) / 6);
    this._tone(out, t, 0.2, 'sine', 130, 48, 0.9); this._noise(out, t, 0.05, 'highpass', 6500, 4500, 0.8, 0.28);
    this._tone(out, t + 0.02, 0.1, 'triangle', f, f, 0.5); this._tone(out, t + 0.1, 0.36, 'triangle', f * 1.5, f * 1.5, 0.55, 0.004); this._tone(out, t + 0.1, 0.28, 'sine', f * 3, f * 3, 0.13, 0.004);
    if (head) this._tone(out, t + 0.05, 0.4, 'sine', f * 2.52, f * 2.52, 0.2, 0.004);
  }
  // multi-kill / streak fanfare: more notes the higher the tier (1..4)
  streak(tier = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.16, out = this._out(0.42, 0), notes = [[659, 988], [659, 880, 1319], [587, 784, 988, 1480], [523, 659, 784, 1047, 1568]][Math.max(0, Math.min(3, tier - 1))];
    notes.forEach((f, i) => { this._tone(out, t + i * 0.085, 0.34, 'triangle', f, f, 0.5, 0.008); this._tone(out, t + i * 0.085, 0.22, 'sawtooth', f / 2, f / 2, 0.14, 0.008); });
    if (tier >= 3) this._noise(out, t, 0.6, 'bandpass', 900, 5200, 0.9, 0.3, 0.25);
  }
  // announcer strip: radio squelch + a short call sign. 0 ally arrives, 1 enemy arrives, 2 information, 3 warning
  announce(kind = 2) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, out = this._out(0.3, 0), seq = kind === 0 ? [784, 1175] : kind === 1 ? [740, 554] : kind === 3 ? [622, 622] : [880];
    this._noise(out, t, 0.05, 'bandpass', 2600, 1800, 2, 0.5);
    seq.forEach((f, i) => this._tone(out, t + 0.06 + i * 0.12, 0.16, 'square', f, f, 0.22, 0.005));
  }
  reload(stage) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, out = this._out(0.42, 0.15);
    if (stage === 0) { this._noise(out, t, 0.05, 'bandpass', 2400, 1200, 3, 0.8); this._tone(out, t + 0.02, 0.05, 'square', 320, 180, 0.25); }
    else if (stage === 1) { this._noise(out, t, 0.06, 'bandpass', 1600, 700, 2.5, 0.9); this._tone(out, t, 0.06, 'square', 240, 120, 0.4); }
    else { this._noise(out, t, 0.04, 'bandpass', 3200, 1800, 4, 1.0); this._tone(out, t + 0.03, 0.05, 'square', 500, 250, 0.35); }
  }
  // knife: the cut through the air (own swing when no position is given) and the blade going home
  swing(x, y, z) { if (!this.ctx) return; const s = x === undefined ? { g: 0.5, pan: -0.2 } : this._spatial(x, y, z, 5, 40); if (!s) return; const t = this.ctx.currentTime, out = this._out(s.g, s.pan); this._noise(out, t + 0.07, 0.19, 'bandpass', 800, 5200, 2.2, 0.85, 0.08); }
  stab(x, y, z) { if (!this.ctx) return; const s = x === undefined ? { g: 0.75, pan: 0 } : this._spatial(x, y, z, 6, 50); if (!s) return; const t = this.ctx.currentTime, out = this._out(s.g, s.pan); this._noise(out, t, 0.08, 'lowpass', 1500, 280, 1, 0.9); this._tone(out, t, 0.11, 'sine', 170, 62, 0.85); this._noise(out, t + 0.012, 0.05, 'bandpass', 3800, 2000, 3, 0.3); }
  dry() { if (!this.ctx) return; this._noise(this._out(0.3, 0), this.ctx.currentTime, 0.03, 'bandpass', 3000, 2000, 5, 0.9); }
  step(sprint) { if (!this.ctx) return; const t = this.ctx.currentTime, out = this._out(sprint ? 0.26 : 0.17, Math.random() * 0.3 - 0.15); this._noise(out, t, 0.09, 'lowpass', 520 + Math.random() * 260, 110, 0.9, 0.9, 0.004); }
  jump(superJump) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, out = this._out(superJump ? 0.75 : 0.25, 0);
    if (superJump) { this._tone(out, t, 0.3, 'sine', 90, 320, 0.7, 0.02); this._noise(out, t, 0.55, 'bandpass', 500, 3200, 1.2, 0.7, 0.05); this._tone(out, t, 0.12, 'sine', 70, 30, 1.1); }
    else this._noise(out, t, 0.12, 'lowpass', 500, 150, 1, 0.7);
  }
  land(hard) { if (!this.ctx) return; const t = this.ctx.currentTime, out = this._out(hard ? 1 : 0.3, 0); this._tone(out, t, hard ? 0.5 : 0.12, 'sine', hard ? 85 : 110, 28, 1.1); this._noise(out, t, hard ? 0.7 : 0.14, 'lowpass', hard ? 900 : 500, 80, 0.7, 0.8); }
  dash() { if (!this.ctx) return; const t = this.ctx.currentTime, out = this._out(0.8, 0); this._noise(out, t, 0.42, 'bandpass', 700, 4200, 1.4, 0.9, 0.03); this._tone(out, t, 0.3, 'sawtooth', 110, 420, 0.25, 0.03); }
  bash(x, y, z) { if (!this.ctx) return; const s = this._spatial(x, y, z, 8, 80); if (!s) return; const t = this.ctx.currentTime, out = this._out(s.g, s.pan); this._tone(out, t, 0.16, 'triangle', 190, 55, 1.0); this._noise(out, t, 0.12, 'bandpass', 1300, 400, 1, 0.8); this._tone(out, t, 0.2, 'square', 900, 500, 0.18); }
  deflect(x, y, z, own) {
    if (!this.ctx) return;
    const s = own ? { g: 0.8, pan: 0 } : this._spatial(x, y, z, 8, 90);
    if (!s) return;
    const t = this.ctx.currentTime, out = this._out(s.g * 0.8, s.pan), f = 1300 + Math.random() * 700;
    this._tone(out, t, 0.22, 'sine', f, f * 0.55, 0.6); this._tone(out, t, 0.16, 'triangle', f * 2.02, f * 1.2, 0.3); this._noise(out, t, 0.05, 'highpass', 6000, 4000, 1, 0.5);
  }
  ui(kind = 0) { if (!this.ctx) return; const t = this.ctx.currentTime, out = this._out(0.25, 0); if (kind === 0) this._tone(out, t, 0.05, 'square', 1200, 900, 0.3); else if (kind === 1) { this._tone(out, t, 0.08, 'triangle', 660, 660, 0.5); this._tone(out, t + 0.08, 0.14, 'triangle', 990, 990, 0.5); } else this._tone(out, t, 0.12, 'sawtooth', 220, 110, 0.3); }
  levelUp() { if (!this.ctx) return; const t = this.ctx.currentTime, out = this._out(0.4, 0); [523, 659, 784, 1047].forEach((f, i) => this._tone(out, t + i * 0.09, 0.3, 'triangle', f, f, 0.5, 0.01)); }

  // continuous sounds (shield hum, tank engine) — started lazily, gain driven every frame
  loop(name, on, param = 0) {
    if (!this.ctx) return;
    let L = this.loops[name];
    if (!L) {
      if (!on) return;
      const c = this.ctx, g = c.createGain(); g.gain.value = 0; g.connect(this.master);
      L = this.loops[name] = { g, osc: [] };
      const mk = (type, f, lvl) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; const og = c.createGain(); og.gain.value = lvl; o.connect(og); og.connect(g); o.start(); L.osc.push(o); return o; };
      if (name === 'shield') { mk('sawtooth', 92, 0.12); mk('sine', 184, 0.25); mk('sine', 277, 0.1); }
      else { mk('sawtooth', 38, 0.5); mk('square', 57, 0.18); const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260; const ng = c.createGain(); ng.gain.value = 0.5; s.connect(f); f.connect(ng); ng.connect(g); s.start(); }
    }
    const tgt = on ? (name === 'shield' ? 0.22 : 0.3 + param * 0.25) : 0;
    L.g.gain.setTargetAtTime(tgt, this.ctx.currentTime, 0.06);
    if (name === 'tank' && on) { L.osc[0].frequency.setTargetAtTime(38 + param * 34, this.ctx.currentTime, 0.1); L.osc[1].frequency.setTargetAtTime(57 + param * 50, this.ctx.currentTime, 0.1); }
  }
}
