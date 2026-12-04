// Comfort layer (motion-sickness guard).
//
// Everything that moves, tilts, zooms or smears the picture WITHOUT the player's hand asking for it is scaled from here:
// head bob, strafe roll, vault tilt, screen shake, FOV kicks, radial blur, lens fringing / grain. The defaults are the
// comfortable ones; the settings panel can bring the original effects back. It also owns the field of view (counted the way
// other shooters count it), a frame-rate readout and the dynamic-resolution governor that keeps the frame rate up.
//
// RULE for new camera effects: never write to camera.rotation / camera.position / camera.fov with a fixed amount —
// go through player.addShake() (scaled here), or multiply by comfort.motion / comfort.speedFx / comfort.shake.
import { settings, saveSettings } from './settings.js';

const DEFAULTS = {
  hfov: 100,      // horizontal field of view on a 16:9 screen, degrees (80..120)
  camMotion: 0,   // 0 off · 0.4 light · 1 original — head bob, strafe roll, vault tilt, landing dip
  shake: 0.3,     // 0..1 — strength of hit / explosion / gunfire screen shake
  speedFx: 0,     // 0 / 1 — FOV stretch when sprinting / dashing / super-jumping, radial dash blur
  lensFx: 0,      // 0 / 1 — chromatic aberration, film grain, heavy vignette
  dynRes: 1,      // 0 / 1 — lower the render resolution automatically while frames are being dropped
  showFps: 1,     // 0 / 1 — frame-rate readout under the minimap
  battleFx: 1,    // 0.5 sparse · 1 standard · 1.5 dense — smoke, dust and haze left hanging after explosions (gfx/aftermath.js)
};
for (const k in DEFAULTS) if (typeof settings[k] !== 'number' || !Number.isFinite(settings[k])) settings[k] = DEFAULTS[k];
const lim = (v, a, b) => (v < a ? a : v > b ? b : v);
settings.hfov = lim(settings.hfov, 80, 120); settings.camMotion = lim(settings.camMotion, 0, 1); settings.shake = lim(settings.shake, 0, 1);

const DEG = Math.PI / 180;
export const comfort = {
  /** Vertical FOV (degrees) for the cameras. The setting is the horizontal angle on a 16:9 screen; wider screens see more (Hor+). */
  get vfov() { return (2 * Math.atan(Math.tan((settings.hfov * DEG) / 2) * (9 / 16))) / DEG; },
  /** 0..1: head bob, strafe roll, vault tilt. */
  get motion() { return settings.camMotion; },
  /** How far the eye sinks on landing (never fully off: it is the only cue that the feet touched down). */
  get landDip() { return 0.35 + 0.65 * settings.camMotion; },
  /** The rifle keeps swinging a little even with camera motion off — it moves in the hands, not the world. */
  get weaponBob() { return 0.6 + 0.4 * settings.camMotion; },
  /** 0..1 multiplier on every screen shake. */
  get shake() { return settings.shake; },
  /** 0..1: FOV kicks and the dash blur. */
  get speedFx() { return settings.speedFx; },
  /** 0..1: lens artefacts in the final grade. */
  get lens() { return settings.lensFx; },
};

// ---------------------------------------------------------------------------------------------------------------------
// Frame pacing. A frame rate below the display's is the commonest cause of simulator sickness, and the heavy presets
// (4x MSAA on HDR targets, AO, light shafts) are fill-rate bound — so while frames are being dropped the render resolution
// steps down until they are not, and creeps back up when there is room again.
//
// Frame intervals alone cannot steer this: under vsync they only come in whole refreshes (a 17 ms and a 30 ms frame both
// show up as 33 ms on a 60 Hz screen). So whenever a decision is due, a few frames are timed for real — render, then a
// 1-pixel read-back that makes the browser wait until the GPU has finished them. That costs nothing while all is well
// (no probe is taken then) and tells a slow GPU from a slow display (50 Hz panel, throttled browser) or a busy CPU.
const STEP = 0.87, FLOOR = 0.55;
export class FramePacer {
  constructor(gfx) {
    this.gfx = gfx; this.fps = 0; this.worstMs = 0; this.costMs = 0; this.scale = 1;
    this.T = 1 / 60;                                   // interval to hold: 60 fps, or the display's own pace when that is slower
    this.last = 0; this.acc = 0; this.ft = []; this.bad = 0; this.good = 0; this.settle = 4;
    this.probe = 0; this.samples = []; this.onCost = null; this.t0 = 0; this.px = new Uint8Array(4);
    this.prev = null; this.d0 = null;                  // { scale, cost } before the last step down, { scale, avg } where the descent began: did it buy anything?
    this.holdUntil = 0; this.holdFor = 60;             // resolution is not what this machine is short of: leave it alone until then
    this.upWait = 12; this.upAt = -1e9; this.lowT = 0; this.told = false;
    this.el = null; this.shown = '';
  }
  /** Bracket the frame's rendering with begin() / end(). */
  begin() { if (this.probe > 0) this.t0 = performance.now(); }
  end() {
    if (this.probe > 0) {
      try { const r = this.gfx.renderer, gl = r.getContext(); r.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px); } catch { /* context lost: the sample is just short */ }
      this.samples.push((performance.now() - this.t0) / 1000);
      if (--this.probe === 0) {
        const c = this.samples.sort((a, b) => a - b)[this.samples.length >> 1], f = this.onCost;
        this.samples.length = 0; this.onCost = null; this.costMs = c * 1000; this.last = 0;      // (probed frames are not a frame rate)
        if (f) f(c, performance.now());
      }
      return;
    }
    this._tick();
  }
  _probe(f) { this.probe = 3; this.onCost = f; this.acc = 0; this.ft.length = 0; }
  _tick() {
    const now = performance.now(), ft = this.last ? (now - this.last) / 1000 : 0;
    this.last = now;
    if (ft <= 0 || ft > 1) { this.acc = 0; this.ft.length = 0; return; }           // first frame, or the tab was away: not a frame rate
    this.acc += ft; this.ft.push(ft);
    if (this.acc < 0.5 || this.ft.length < 3) return;
    const f = this.ft, n = f.length, win = this.acc;
    f.sort((a, b) => a - b);
    const worst = f[n - 1], med = f[n >> 1], avg = n > 3 ? (win - worst) / (n - 1) : win / n;   // one hitch (shader compile, GC) is not a trend
    this.fps = n / win; this.worstMs = worst * 1000; this.acc = 0; f.length = 0;
    if (med < this.T / 1.13) this.T = Math.max(1 / 60, med);                      // frames do come faster than the pace that was accepted
    const slow = avg > this.T * 1.13;
    if (this.settle > 0) this.settle--;                                           // the first windows after a resize are not representative
    else if (!settings.dynRes) { if (this.scale !== 1) this._set(1, now, false); }
    else if (slow) {
      this.good = 0; this.bad++;
      const stuck = this.scale <= FLOOR || now < this.holdUntil;                  // nothing further to try right now
      if (this.bad >= 2 && !stuck) { this.bad = 0; this._probe((cost, t) => this._slow(cost, avg, t)); }
      else if (this.bad >= 2 && this.d0 && now >= this.holdUntil) { if (avg > this.d0.avg * 0.95) this._giveUp(now, avg); else this.d0 = null; }   // at the floor: was the way down worth it?
      // nothing left to give and still dropping frames: say so once
      this.lowT = stuck ? this.lowT + win : 0;
      if (this.lowT > 8 && avg > 1 / 50 && !this.told) { this.told = true; const g = typeof window !== 'undefined' && window.__game; if (g && g.tip && g.mode === 'play') g.tip('帧率偏低（低帧率容易引起眩晕）：建议按 <kbd>Esc</kbd> 打开「设置」，把画质调低一档后刷新页面。', 9); }
    } else {
      this.bad = 0; this.lowT = 0; this.good += win;
      if (this.good > 4) this.d0 = null;
      // room to go back up? only if a frame at the next step would still fit comfortably (asked less often each time the answer is no)
      if (this.scale < 1 && this.good >= this.upWait) {
        this.good = 0;
        this._probe((cost, t) => { if (cost * 1.3 < this.T * 0.85) this._set(Math.min(1, this.scale / STEP), t, false); else this.upWait = Math.min(60, this.upWait * 1.5); });
      }
    }
    this._readout();
  }
  // Frames are late. `cost` = seconds it really takes to produce one at the current resolution, `avg` = the interval they arrive at.
  _slow(cost, avg, now) {
    // Under vsync a late frame waits for the next refresh, so a GPU-bound frame always costs more than half the interval it
    // arrives at. Less than half: it is ready long before it is shown — the display (or the browser) sets this pace.
    if (cost < avg * 0.5) { this.T = avg; this.prev = null; return; }
    if (this.prev && this.prev.scale > this.scale && cost > this.prev.cost * 0.96) { this._giveUp(now, avg); return; }   // the last step bought nothing
    if (this.scale <= FLOOR) return;
    this.prev = { scale: this.scale, cost };
    if (!this.d0) this.d0 = { scale: this.scale, avg };                           // where this descent started
    this._set(Math.max(FLOOR, this.scale * (cost > this.T * 1.4 ? STEP * STEP : STEP)), now, true);
  }
  // Resolution is not what this machine is short of (CPU / geometry bound). Undo the last step — or the whole descent, if it
  // bought no frame rate at all — and leave the resolution alone for a while, longer each time.
  _giveUp(now, avg) {
    const back = this.d0 && avg > this.d0.avg * 0.95 ? this.d0.scale : this.prev ? this.prev.scale : this.scale;
    this.prev = null; this.d0 = null; this.holdUntil = now + this.holdFor * 1000; this.holdFor = Math.min(600, this.holdFor * 2);
    if (back !== this.scale) this._set(back, now, false);
  }
  _set(s, now, down) {
    // a step up that had to be taken back within a few seconds: no room there, wait longer before the next try
    if (down) this.upWait = now - this.upAt < 6000 ? Math.min(120, this.upWait * 2) : 12; else this.upAt = now;
    this.scale = s; this.bad = 0; this.good = 0; this.settle = 2;
    this.gfx.setResScale(s); this._readout();
  }
  _readout() {
    if (!this.el) {
      const hud = document.getElementById('hud'); if (!hud) return;
      this.el = document.createElement('div'); this.el.id = 'fps';
      this.el.style.cssText = 'position:absolute;left:18px;top:258px;font:10px var(--mono);color:var(--faint);letter-spacing:.08em;pointer-events:none';
      hud.appendChild(this.el);
    }
    const t = settings.showFps ? `FPS ${Math.round(this.fps)}${this.scale < 0.995 ? ` · 渲染 ${Math.round(this.scale * 100)}%` : ''}` : '';
    if (t !== this.shown) { this.shown = t; this.el.textContent = t; }
    const live = document.getElementById('set-fps-live');
    if (live && live.offsetParent) live.textContent = `当前帧率 ${Math.round(this.fps)} FPS · 最慢一帧 ${this.worstMs.toFixed(0)} ms · 渲染分辨率 ${Math.round(this.scale * 100)}%${this.costMs ? ` · 单帧渲染耗时 ${this.costMs.toFixed(1)} ms` : ''}`;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Settings UI. Built here (not in index.html) so the options, their defaults and what they do live in one file.
function installUI() {
  const card = document.querySelector('#settings .card');
  if (!card || document.getElementById('set-comfort')) return;
  const box = document.createElement('div'); box.id = 'set-comfort'; box.style.display = 'contents';
  box.innerHTML = `
  <div class="set-row"><label>视野 FOV</label><input type="range" data-k="hfov" min="80" max="120" step="1"><output></output></div>
  <div class="set-row"><label>镜头晃动</label><div class="seg" data-k="camMotion"><button data-v="0">关</button><button data-v="0.4">轻微</button><button data-v="1">原版</button></div></div>
  <div class="set-row"><label>屏幕震动</label><input type="range" data-k="shake" min="0" max="1" step="0.05"><output></output></div>
  <div class="set-row"><label>速度特效</label><div class="seg" data-k="speedFx"><button data-v="0">关</button><button data-v="1">开</button></div></div>
  <div class="set-row"><label>镜头滤镜</label><div class="seg" data-k="lensFx"><button data-v="0">关</button><button data-v="1">开</button></div></div>
  <div class="set-row"><label>战场烟尘</label><div class="seg" data-k="battleFx"><button data-v="0.5">少</button><button data-v="1">标准</button><button data-v="1.5">浓</button></div></div>
  <div class="set-row"><label>动态分辨率</label><div class="seg" data-k="dynRes"><button data-v="1">开</button><button data-v="0">关</button></div></div>
  <div class="set-row"><label>显示帧率</label><div class="seg" data-k="showFps"><button data-v="1">开</button><button data-v="0">关</button></div></div>
  <p class="hint">防眩晕：<b>镜头晃动</b> = 走路时的上下起伏、横移时的画面侧倾、翻越时的镜头倾斜；<b>速度特效</b> = 冲刺 / 突进 / 超级跳时的视野拉伸和径向模糊；<b>镜头滤镜</b> = 画面边缘的色散、胶片颗粒和重暗角。这几项默认关闭。视野为 16:9 屏幕上的水平视野，和其他射击游戏的数值含义一致。帧率跟不上屏幕刷新率时，<b>动态分辨率</b>会自动降低渲染分辨率来保持流畅。<b>战场烟尘</b> = 爆炸后滞留的烟柱、尘土和飘过街道的硝烟，只影响画面，不晃动镜头；觉得遮挡视线或帧率吃紧可以调少。</p>
  <p class="hint" id="set-fps-live"></p>`;
  // the old slider drove the vertical angle (78° there is 110° across): keep its row in the page for menus.js, out of sight
  const old = document.getElementById('set-fov'), oldRow = old && old.closest('.set-row');
  if (oldRow) { oldRow.style.display = 'none'; oldRow.after(box); }
  else card.insertBefore(box, card.querySelector('.hint') || card.lastElementChild);
  card.style.maxHeight = '94vh'; card.style.overflowY = 'auto';                   // the panel is taller than a 720p screen now
  for (const el of box.querySelectorAll('.seg')) {
    const k = el.dataset.k, sync = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === settings[k]));
    el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { settings[k] = Number(b.dataset.v); sync(); saveSettings(); }));
    sync();
  }
  for (const el of box.querySelectorAll('input[type=range]')) {
    const k = el.dataset.k, o = el.nextElementSibling, sync = () => { o.textContent = k === 'hfov' ? settings[k] + '°' : Math.round(settings[k] * 100) + '%'; };
    el.value = settings[k]; sync();
    el.addEventListener('input', () => { settings[k] = Number(el.value); sync(); });
    el.addEventListener('change', saveSettings);
  }
  // keep a centre dot on screen while the crosshair's hairs are hidden (sprinting, shield up): a fixed point to look at steadies the eyes
  const css = document.createElement('style');
  css.textContent = '#crosshair.dotonly > i:not(.dot) { opacity: 0 !important; }';
  document.head.appendChild(css);
}
if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installUI); else installUI(); }
