// Air raid, client side: what the player is told. Owns its own HUD pieces (the alert panel under the minimap with the
// countdown, the red band and the aircraft drawn over the minimap), the siren / jet roar / bomb whistles, and the world visuals in
// gfx/airstrike.js. main.js only has to create it, pass it the server's 'as' events and call update() once a frame.
import { AIRSTRIKE as A, blastSpill, bombRun, laneThreat, makeLane, planStrike } from '/shared/airstrike.js';
import { AirstrikeFx } from '../gfx/airstrike.js';

const MM = 220, MM_R = 95;            // minimap size (px) and the radius it shows (m): must match Hud._minimap
const ICON = '<svg viewBox="0 0 24 24"><path d="M12 2.6 22.4 21H1.6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9.2v6M12 17.4v1.6" stroke="currentColor" stroke-width="2.2"/></svg>';
const ARROW = '<svg viewBox="0 0 24 24"><path d="M12 3l7.5 9.5h-4.7V21h-5.6v-8.5H4.5z" fill="currentColor"/></svg>';
// Camera shake. Every blast is an ordinary explosion and shakes the camera through the one existing path (fx.onShake →
// player.addShake, scaled by the comfort settings). But a raid is some hundred big explosions in half a minute: left
// alone they would rumble the camera of everybody on the map for the whole raid. So while bombs fall, a blast shakes at
// full strength only within SHAKE_NEAR metres, less and less beyond that, and not at all from SHAKE_FAR on.
const SHAKE_NEAR = 14, SHAKE_FAR = 60;
const shakeGain = (d) => { const f = d > SHAKE_NEAR ? Math.max(0, 1 - (d - SHAKE_NEAR) / (SHAKE_FAR - SHAKE_NEAR)) : 1; return f * f; };

export class Airstrike {
  constructor(game) {
    this.g = game; this.k = null; this.fx = new AirstrikeFx(game.gfx, game.world);
    this.info = { c: 0, clear: 0 }; this.mmT = 0; this.sir = null; this.drone = null; this.txt = {};
    this.live = false; this.shakeHooked = false; this.top = 0;
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/css/airstrike.css'; document.head.appendChild(css);
    const el = (this.el = document.createElement('div'));
    el.id = 'air-alert'; el.className = 'hidden';
    el.innerHTML = `<div class="aa-head">${ICON}<b data-k="title"></b><span><small data-k="label"></small><em data-k="sec"></em></span></div>` +
      `<div class="aa-bar"><i></i></div><div class="aa-body"><i class="aa-arrow">${ARROW}</i><p><b data-k="main"></b><small data-k="sub"></small></p></div>`;
    document.getElementById('hud').appendChild(el);
    this.above = {};                                    // other panels of this corner, looked up when they exist: see panel()
    this.bar = el.querySelector('.aa-bar i'); this.arrow = el.querySelector('.aa-arrow');
    this.parts = {}; for (const n of el.querySelectorAll('[data-k]')) this.parts[n.dataset.k] = n;
    const mm = document.createElement('canvas'); mm.id = 'air-map'; mm.width = mm.height = MM;
    document.getElementById('minimap-wrap').appendChild(mm); this.mm = mm.getContext('2d');
  }

  /** the room clock (s) as well as this browser knows it; null before the first snapshot of a room */
  now() { const n = this.g.net; return n.offset === null ? null : (performance.now() - n.offset) / 1000; }

  // ---- server events (see server/airstrike.js)
  onEvent(e) {
    const g = this.g, k = this.k;
    if (e[1] === 1) {
      const lane = makeLane(e[4], e[5], e[6], e[7]), plan = planStrike(e[2], lane, g.world.bases), now = this.now();
      this.k = { lane, startAt: e[3], sorties: plan.sorties, bombs: plan.bombs, duration: plan.duration, over: 0, whistle: 0, whistleT: 0 };
      this.fx.begin(this.k);
      if (!this.shakeHooked && g.fx.onShake) { this.shakeHooked = true; const pass = g.fx.onShake; g.fx.onShake = (a, d = 0) => pass(this.live ? a * shakeGain(d) : a, d); }
      const left = now === null ? A.warning : e[3] - now;
      if (left > 1.5) { this.say('空袭警报', '空军轰炸即将开始', `约 ${Math.round(left)} 秒后投弹，${plan.sorties.length} 架轰炸机轮番轰炸约 ${Math.round(plan.duration)} 秒，不分敌我 · 撤离小地图上的红色轰炸带`, 'bad', 6); this.siren(left); }
    } else if (e[1] === 2) {
      this.siren(0);
      if (k && !e[2]) this.say('空袭', '空军轰炸开始', '远离红色轰炸带，或躲进室内、地道', 'bad', 4);
    } else if (e[1] === 3) {
      if (k && !k.over) { this.finish(); this.say('空袭', '空军轰炸结束', '警报解除', 'info', 4.5); }
    } else if (e[1] === 4) g.deathBy = '死于空军轰炸';
  }

  // Global announcement: the notice bar of ui/feedback.js when the game has one, the centre banner otherwise.
  say(kicker, main, sub, cls, dur) {
    const g = this.g;
    if (g.fb && typeof g.fb.notice === 'function') g.fb.notice(kicker, main, sub, { cls, sound: -1, dur });
    else g.hud.banner(main, sub, dur);
  }

  finish() {
    this.k.over = this.g.time; this.fx.end(); this.siren(0);
    const a = this.g.audio;
    a.play('allclear', { gain: 0.2, jitter: 0, send: 0.25 });                    // the steady note of the all-clear (sfx/bank.js)
  }

  clear() {
    this.k = null; this.live = false; this.fx.clear(); this.siren(0); this.hum(false);
    this.el.className = 'hidden'; this.mm.clearRect(0, 0, MM, MM); this.txt = {};
  }

  // ---- per frame
  update(dt) {
    const g = this.g, k = this.k;
    if (g.mode !== 'play') { if (k) this.clear(); return; }
    const now = k ? this.now() : null;
    if (now === null) return;
    const t = now - k.startAt;                                  // < 0: counting down
    this.live = !k.over && t > -0.5;                            // bombs are falling: far blasts shake the camera less (shakeGain)
    const busy = this.fx.update(now, dt, g.time, g.env.daylight, g.gfx.camera);
    if (!k.over && t > k.duration + 4) this.finish();           // the all-clear never arrived: do not sound the alarm for ever
    const panel = !k.over || g.time - k.over < 5;
    if (!panel && !busy) { this.clear(); return; }
    this.hum(this.fx.flying);
    // whistle of the bombs that are about to land close by
    const a = g.audio;
    while (k.whistle < k.bombs.length && t >= k.bombs[k.whistle].t - 1.4) {
      const b = k.bombs[k.whistle++];
      if (!a.ctx || t > b.t - 0.5 || g.time - k.whistleT < 0.09) continue;
      const s = a._spatial(b.x, b.y, b.z, 22, 85);
      if (s) { k.whistleT = g.time; a.play('bombfall', { gain: s.g * 0.5, pan: s.pan, rate: 1.3 / (b.t - t), jitter: 0.04, send: 0.2 }); }      // 1.3 s of falling bomb, sped up to end on the impact
    }
    const tk = g.tankctl.active, p = tk ? g.tankctl.s : g.player.pos, yaw = tk ? g.tankctl.aimYaw : g.player.yaw;
    if (panel) this.panel(k, t, p, yaw, tk); else this.el.className = 'hidden';
    this.mmT -= dt;
    if (this.mmT <= 0) { this.mmT = 0.066; this.minimap(k, t, p, yaw, panel); }
  }

  set(key, v) { if (this.txt[key] !== v) { this.txt[key] = v; this.parts[key].textContent = v; } }

  panel(k, t, p, yaw, inTank) {
    const g = this.g, L = k.lane, I = this.info;
    let cls = 'safe', main, sub = '', arrow = false;
    if (k.over) {
      this.set('title', '空袭结束'); this.set('label', ''); this.set('sec', '');
      this.bar.style.transform = 'scaleX(0)'; main = '警报解除';
    } else {
      const lvl = laneThreat(L, g.world.bases, p.x, p.z, I), off = Math.abs(I.c), n = Math.max(1, Math.ceil(I.clear));
      if (!g.player.alive) main = '等待重新部署';
      else if (!inTank && p.y < g.world.surfaceAt(p.x, p.z) - 1.5) { main = '你在地下掩体内'; sub = '炸弹伤不到这里'; }
      else if (lvl === 2) { cls = 'danger'; arrow = true; main = '你在轰炸带内！'; sub = `沿箭头撤离 ${n} 米 · 或进地道、室内`; }
      else if (lvl === 1) { cls = 'near'; arrow = true; main = '紧邻轰炸带'; sub = `沿箭头再远离 ${n} 米`; }
      else if (off < A.halfWidth + blastSpill()) { main = '你在安全区'; sub = '军营防空圈内不会落弹'; }
      else { main = '你在安全区'; sub = `距轰炸带 ${Math.round(off - A.halfWidth)} 米`; }
      if (t < 0) {
        this.set('title', '空袭警报'); this.set('label', '投弹倒计时'); this.set('sec', String(Math.ceil(-t)));
        this.bar.style.transform = `scaleX(${Math.max(0, Math.min(1, 1 + t / A.warning)).toFixed(3)})`;
        if (-t < 6) cls += ' urgent';
      } else {
        this.set('title', '空军轰炸中'); this.set('label', '剩余'); this.set('sec', String(Math.max(0, Math.ceil(k.duration - t))));
        this.bar.style.transform = `scaleX(${Math.max(0, Math.min(1, 1 - t / k.duration)).toFixed(3)})`;
        cls += ' bombing';
      }
      if (arrow) {
        // shortest way out is straight across the lane, away from its centre line; turn that into a screen direction
        const sg = I.c < 0 ? -1 : 1, ex = -L.uz * sg, ez = L.ux * sg, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        this.arrow.style.transform = `rotate(${Math.atan2(ex * -fz + ez * fx, ex * fx + ez * fz).toFixed(3)}rad)`;
      }
    }
    this.set('main', main); this.set('sub', sub);
    cls = 'on ' + cls + (arrow ? ' arrow' : '');
    if (this.el.className !== cls) this.el.className = cls;
    // This corner is shared: the FPS readout (comfort.js, #fps) sits under the network line, and the tank depot panel
    // (ui/hud.js, #depot) below that while a tank is being rebuilt. Start below whichever of them is showing.
    let top = 0;
    for (const id of ['fps', 'depot']) {
      const e = (this.above[id] ||= document.getElementById(id));
      if (e && e.textContent && (id !== 'depot' || e.classList.contains('on'))) top = Math.max(top, e.offsetTop + e.offsetHeight + 8);
    }
    if (top !== this.top) { this.top = top; this.el.style.top = top ? `${top}px` : ''; }
  }

  // The lane over the minimap: same transform as Hud._minimap (player in the middle, map turned to the view).
  minimap(k, t, p, yaw, show) {
    const g = this.mm, L = k.lane, sc = MM / (MM_R * 2), hw = A.halfWidth, e = 80;
    g.clearRect(0, 0, MM, MM);
    if (!show || k.over) return;
    const ax = L.ax - L.ux * e, az = L.az - L.uz * e, bx = L.bx + L.ux * e, bz = L.bz + L.uz * e, nx = -L.uz * hw, nz = L.ux * hw;
    const blink = t < 0 && -t < 6 ? 0.6 + 0.4 * Math.sin(this.g.time * 12) : 1;
    g.save(); g.translate(MM / 2, MM / 2); g.rotate(yaw); g.scale(sc, sc); g.translate(-p.x, -p.z);
    g.beginPath(); g.moveTo(ax + nx, az + nz); g.lineTo(bx + nx, bz + nz); g.lineTo(bx - nx, bz - nz); g.lineTo(ax - nx, az - nz); g.closePath();
    g.fillStyle = `rgba(255, 56, 36, ${(0.3 * blink).toFixed(3)})`; g.fill();
    g.lineWidth = 1.5 / sc; g.strokeStyle = `rgba(255, 120, 96, ${(0.95 * blink).toFixed(3)})`; g.setLineDash([5 / sc, 3 / sc]);
    g.beginPath(); g.moveTo(ax + nx, az + nz); g.lineTo(bx + nx, bz + nz); g.moveTo(ax - nx, az - nz); g.lineTo(bx - nx, bz - nz); g.stroke(); g.setLineDash([]);
    // chevrons along the centre line: the way the bombers fly
    g.strokeStyle = 'rgba(255, 200, 180, .7)'; g.lineWidth = 1.4 / sc; g.beginPath();
    for (let s = 12; s < L.len; s += 26) { const cx = L.ax + L.ux * s, cz = L.az + L.uz * s; g.moveTo(cx - L.ux * 4 - L.uz * 4, cz - L.uz * 4 + L.ux * 4); g.lineTo(cx, cz); g.lineTo(cx - L.ux * 4 + L.uz * 4, cz - L.uz * 4 - L.ux * 4); }
    g.stroke();
    // every aircraft over or near the lane (an arrowhead on its own track), and behind each the front of its bombs going off
    const lag = bombRun().lag, sp = A.stickSpread + 3;
    for (const so of k.sorties) {
      const s = (t - so.t0) * A.speed, hit = s - lag * A.speed, ox = -L.uz * so.c, oz = L.ux * so.c;
      if (hit > 0 && hit < L.len) {
        const cx = L.ax + L.ux * hit + ox, cz = L.az + L.uz * hit + oz;
        g.strokeStyle = '#fff3c4'; g.lineWidth = 2.6 / sc; g.beginPath(); g.moveTo(cx - L.uz * sp, cz + L.ux * sp); g.lineTo(cx + L.uz * sp, cz - L.ux * sp); g.stroke();
      }
      if (s > -260 && s < L.len + 260) {
        const cx = L.ax + L.ux * s + ox, cz = L.az + L.uz * s + oz, a = 7, w = 4.5;
        g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(cx + L.ux * a, cz + L.uz * a); g.lineTo(cx - L.ux * a - L.uz * w, cz - L.uz * a + L.ux * w); g.lineTo(cx - L.ux * a * 0.4, cz - L.uz * a * 0.4); g.lineTo(cx - L.ux * a + L.uz * w, cz - L.uz * a - L.ux * w); g.closePath(); g.fill();
      }
    }
    g.globalCompositeOperation = 'destination-out';              // the camps are spared: punch their circles out of the band
    for (const b of this.g.world.bases) { g.beginPath(); g.arc(b.x, b.z, A.baseSafeRadius - A.edgeInset, 0, 7); g.fill(); }
    g.restore();
  }

  // ---- sound (synthesized like everything in audio.js; silent until the browser has unlocked audio)
  siren(seconds) {
    const a = this.g.audio, c = a.ctx;
    if (this.sir) { const s = this.sir; this.sir = null; s.g.gain.cancelScheduledValues(c.currentTime); s.g.gain.setTargetAtTime(0, c.currentTime, 0.4); for (const o of s.o) o.stop(c.currentTime + 2.5); }
    if (!c || seconds <= 0) return;
    const t0 = c.currentTime, g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 1400; f.connect(g); g.connect(a.master);
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.085, t0 + 1.5);
    const o = [1, 1.26].map((m, i) => {
      const x = c.createOscillator(); x.type = i ? 'triangle' : 'sawtooth'; x.frequency.setValueAtTime(290 * m, t0);
      for (let t = 0; t < seconds + 3; t += 5) { x.frequency.linearRampToValueAtTime(600 * m, t0 + t + 2.2); x.frequency.linearRampToValueAtTime(290 * m, t0 + t + 5); }
      x.connect(f); x.start(t0); x.stop(t0 + seconds + 8); return x;
    });
    this.sir = { g, o };
  }

  /**
   * The jets: one roar that follows the nearest aircraft. Filtered noise with a thin turbine whine on top; louder as it
   * closes, brighter while it is coming at you and duller once it has gone past.
   */
  hum(on) {
    const a = this.g.audio, c = a.ctx;
    if (!c) return;
    if (!on) { if (this.drone) { const d = this.drone; this.drone = null; d.g.gain.setTargetAtTime(0, c.currentTime, 0.5); for (const o of d.o) o.stop(c.currentTime + 3); } return; }
    if (!this.drone) {
      const g = c.createGain(), f = c.createBiquadFilter(), hp = c.createBiquadFilter(), src = c.createBufferSource(), osc = c.createOscillator(), og = c.createGain();
      g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = 500; f.Q.value = 0.5; hp.type = 'highpass'; hp.frequency.value = 55;
      src.buffer = a.noise; src.loop = true; src.connect(hp); hp.connect(f); f.connect(g); g.connect(a.master); src.start();
      osc.type = 'sawtooth'; osc.frequency.value = 2300; og.gain.value = 0.012; osc.connect(og); og.connect(g); osc.start();
      this.drone = { g, f, osc, o: [src, osc] };
    }
    const n = this.fx.near, d = n.d, now = c.currentTime, close = Math.min(1, 140 / (d + 40));
    this.drone.g.gain.setTargetAtTime(0.5 * close * Math.max(0, 1 - d / 1300), now, 0.12);
    this.drone.f.frequency.setTargetAtTime(260 + (n.closing > 0 ? 1500 : 520) * close, now, 0.2);
    this.drone.osc.frequency.setTargetAtTime(2300 * (1 + 0.14 * n.closing), now, 0.15);
  }
}
