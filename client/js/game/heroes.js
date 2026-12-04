// The heroes on the battlefield, as the local player sees them: everything the server says about abilities (['hs' …],
// ['ha' …], barriers, rage, cooldown changes, what was done to the player) is turned into pictures and sound here, and the
// questions the rest of the client has about heroes are answered here — what a soldier looks like, whether he can be seen,
// whether a round is stopped by an energy barrier.
//
// game.heroes.snd  sounds (herosound.js)       game.heroes.fx  effects and devices (gfx/herofx.js)
// game.heroes.ui   the scope, the drone's camera frame and the cloak tint (HeroUi below)
// The local player's own hero is a kit (kit.js / herokits.js); makeKit is re-exported from here for main.js.
import * as THREE from 'three';
import { FLAG, HEROES } from '/shared/config.js';
import { KIND, KIND_HERO, SHOT_NAME, DEVICE_ID_BASE, barrierCross } from '/shared/heroes.js';
import { clamp } from '/shared/util.js';
import { HeroSound } from './herosound.js';
import { HeroFx } from '../gfx/herofx.js';

export { makeKit } from './herokits.js';
export { Kit } from './kit.js';

const _o = new THREE.Vector3();
const DEG = Math.PI / 180;

export class HeroGame {
  constructor(game) {
    this.g = game; this.snd = new HeroSound(game.audio); this.fx = new HeroFx(game); this.ui = new HeroUi();
    this.barriers = new Map(); this.beacons = []; this.me = { x: 0, y: 0, z: 0, yaw: 0 }; this.whizT = 0;
  }

  // ------------------------------------------------------------------ questions
  /** an enemy Phantom under his cloak: no marker, no name, no dot on the map, no missile lock */
  hidden(e) { return e.kind === KIND.phantom && e.alt && e.team !== this.g.net.team; }
  /** an enemy standing in the light of one of our beacons: seen through walls by the whole side */
  spotted(e) {
    const net = this.g.net;
    if (e.team === net.team) return false;
    for (const k of this.beacons) if (k.team === net.team && (e.x - k.x) ** 2 + (e.z - k.z) ** 2 < k.r * k.r && Math.abs(e.y - k.y) < 14) return true;
    return false;
  }
  tankEmp(id) { const u = this.fx.empTanks.get(id); return u !== undefined && this.g.net.serverTime < u; }
  /** rounds do not pass an enemy barrier: shorten the trace R (player.js traceShot) to where it stands */
  cut(R, ox, oy, oz, dx, dy, dz) {
    if (!this.barriers.size) return;
    const team = this.g.net.team;
    for (const b of this.barriers.values()) {
      if (b.team === team) continue;
      const s = barrierCross(b, ox, oy, oz, ox + dx * R.t, oy + dy * R.t, oz + dz * R.t);
      if (s >= 0) { R.t *= s; R.soldier = null; R.tank = null; R.kind = -3; R.barrier = b.id; R.win = R.door = -1; }
    }
  }
  barrierHit(id, x, y, z) { this.fx.barrierHit(id, x, y, z); }

  /** What soldier `e` looks like right now: fills the fields the character renderer reads (gfx/characters.js). */
  look(e, s, dt) {
    const net = this.g.net, k = e.kind | 0, alive = e.dead < 0;
    if (alive) e.wasBeast = k === KIND.ravager && e.alt;
    s.tpl = e.isPlayer ? (k === KIND.ravager && e.wasBeast ? 'beast' : KIND_HERO[k] || 'vanguard') : null;
    s.ghost = alive && k === KIND.phantom && e.alt ? (e.team === net.team ? 1 : 2) : 0;
    s.spin = alive && k === KIND.vulcan && e.alt ? 1 : 0;
    s.pose = alive && k === KIND.forge && e.alt ? 'tablet' : null;
    s.left = !!e.left; s.emote = e.emote || null; s.emoteId = e.emoteId | 0;
    // an enemy rifle scope at 8x and up catches the light
    if (alive && k === KIND.falcon && e.alt && e.team !== net.team) {
      e.glintT = (e.glintT || 0) - dt;
      if (e.glintT <= 0) { e.glintT = 0.35 + Math.random() * 0.5; this.fx.glint(e.x - Math.sin(e.yaw) * 0.45, e.y + (e.flags & FLAG.CROUCH ? 1.12 : 1.58), e.z - Math.cos(e.yaw) * 0.45); }
    }
  }
  _emote(s, name) { if (s) { s.emote = name; s.emoteId = (s.emoteId | 0) + 1; } }

  // ------------------------------------------------------------------ what the server says
  onEvent(e) {
    const g = this.g;
    switch (e[0]) {
      case 'hs': this._shot(e); break;
      case 'ha': this._ability(e); break;
      case 'hw': { const b = { id: e[1], team: e[2], x: e[3], y: e[4], z: e[5], yaw: e[6], w: e[7], h: e[8] }; if (!this.barriers.has(b.id)) { this.barriers.set(b.id, b); this.fx.barrierUp(b); } break; }
      case 'hb': if (e[2] < 0) { this.barriers.delete(e[1]); this.fx.barrierDown(e[1]); } else this.fx.barrierHp(e[1], e[2]); break;
      case 'hr': g.kit.hr(e[1]); break;
      case 'hc': g.kit.hc(e[1], e[2]); break;
      case 'hz': this._status(e); break;
    }
  }

  // somebody else's hero weapon (or a turret) fired: ['hs', shooter, code, x, y, z]
  _shot(e) {
    const g = this.g, { net, fx, audio, world } = g, id = e[1], w = SHOT_NAME[e[2]] || 'smg', cam = g.gfx.camera.position;
    if (id === net.id) return;
    const s = net.soldiers.get(id);
    if (!s) return;
    let o = null;
    if (id >= DEVICE_ID_BASE) o = this.fx.devMuzzle(id, _o) || _o.set(s.x, s.y + 0.62, s.z);
    else if (s.muzzle && s.drawn === g.frame - 1) o = _o.copy(s.muzzle);
    else o = _o.set(s.x - Math.sin(s.yaw) * 0.6, s.y + (s.flags & FLAG.CROUCH ? 0.95 : 1.4), s.z - Math.cos(s.yaw) * 0.6);
    const ox = o.x, oy = o.y, oz = o.z, dx = e[3] - ox, dy = e[4] - oy, dz = e[5] - oz, len = Math.hypot(dx, dy, dz) || 1, ux = dx / len, uy = dy / len, uz = dz / len;
    if (w === 'pistol') s.left = !s.left;
    const near = Math.hypot(e[3] - cam.x, e[5] - cam.z) < 110;
    const land = (ex, ey, ez, l) => {
      let arrive = null;
      if (near) {
        const h = world.raycast(ox, oy, oz, (ex - ox) / l, (ey - oy) / l, (ez - oz) / l, l + 0.4);
        if (h && h.t > l - 0.8) { const hx = h.x, hy = h.y, hz = h.z, nx = h.nx, ny = h.ny, nz = h.nz, k = h.k, mark = !(h.o && (h.o.door !== undefined || h.o.win !== undefined)); arrive = () => { fx.impact(hx, hy, hz, nx, ny, nz, k, mark); audio.impact(hx, hy, hz, k === 3); }; }
      }
      fx.tracer(ox, oy, oz, ex, ey, ez, arrive);
    };
    if (w === 'pierce') this.fx.beam(ox, oy, oz, e[3], e[4], e[5]);
    else land(e[3], e[4], e[5], len);
    if (w === 'shotgun') {            // the other pellets, roughly where they went
      for (let i = 0; i < 5; i++) {
        const a = 0.05 * Math.sqrt(Math.random()), p = Math.random() * 6.283, sx = Math.cos(p) * a, sy = Math.sin(p) * a;
        let vx = ux + (-uz) * sx, vy = uy + sy, vz = uz + ux * sx;
        const l = Math.hypot(vx, vy, vz); vx /= l; vy /= l; vz /= l;
        const h = world.raycast(ox, oy, oz, vx, vy, vz, 70), t = h ? h.t : 70;
        if (h && near) fx.impact(h.x, h.y, h.z, h.nx, h.ny, h.nz, h.k, !(h.o && (h.o.door !== undefined || h.o.win !== undefined)));
        fx.tracer(ox, oy, oz, ox + vx * t, oy + vy * t, oz + vz * t, null);
      }
    }
    if (w !== 'pistol') fx.muzzle(ox, oy, oz, ux, uy, uz, w === 'sniper' || w === 'pierce' || w === 'shotgun');
    this.snd.shot(w, false, ox, oy, oz);
    if (s.team !== net.team && g.time - this.whizT > 0.12) {        // a round passing close by
      const t = clamp((cam.x - ox) * ux + (cam.y - oy) * uy + (cam.z - oz) * uz, 0, len), d = Math.hypot(ox + ux * t - cam.x, oy + uy * t - cam.y, oz + uz * t - cam.z);
      if (d < 2.4 && t > 6) { audio.whiz(); this.whizT = g.time; }
    }
  }

  // an ability went off: ['ha', who, what, …]
  _ability(e) {
    const g = this.g, { net, player } = g, F = this.fx, S = this.snd, id = e[1], what = e[2], mine = id === net.id;
    const s = mine ? null : net.soldiers.get(id), P = mine ? this.me : s, team = mine ? net.team : s ? s.team : net.teamOf(id);
    const here = (x, y, z) => (mine ? [undefined, 0, 0] : [x, y, z]);       // the player's own sounds are not placed in the world
    const shake = (x, y, z, R, a) => { const d = Math.hypot(x - this.me.x, y - this.me.y, z - this.me.z); if (d < R * 2.5) player.addShake(a * clamp(1.2 - d / (R * 2.5), 0, 1)); };
    if (mine) g.kit.onEvent(what, e);
    switch (what) {
      case 'beacon': {
        const k = { x: e[3], y: e[4], z: e[5], r: e[6], time: e[7], team: e[8], until: g.time + e[7] };
        this.beacons.push(k); F.beacon(k);
        if (s && s.muzzle && s.drawn === g.frame - 1) g.fx.tracer(s.muzzle.x, s.muzzle.y, s.muzzle.z, k.x, k.y, k.z, null);
        break;
      }
      case 'grapple': if (s) { F.rope(id, e[3], e[4], e[5]); S.grapple(s.x, s.y + 1.2, s.z); } break;
      case 'roar': {
        if (!P) break;
        const beast = mine ? !!g.kit.beast : !!s.alt;
        F.roar(P.x, P.y, P.z, e[3], team); S.roar(...here(P.x, P.y + 1.5, P.z), beast);
        this._emote(s, beast ? 'beast_roar' : 'warcry');
        shake(P.x, P.y, P.z, e[3], mine ? 0.35 : 0.5);
        break;
      }
      case 'pounce': if (P) { S.pounce(...here(P.x, P.y + 1, P.z)); g.fx.dustRing(P.x, P.y, P.z, 2.2, false); this._emote(s, s && s.alt ? 'beast_leap' : 'leap'); } break;
      case 'land': F.quake(e[3], e[4], e[5], e[6], false); shake(e[3], e[4], e[5], e[6], 0.8); break;
      case 'beast': {
        if (!P) break;
        F.transform(P.x, P.y, P.z, !!e[3]); shake(P.x, P.y, P.z, 6, 0.5);
        if (mine && e[3]) g.hud.banner('兽形', 'LMB 利爪横扫 · RMB 裂地猛击 · E 飞扑 · F 变回人形', 3.2);
        break;
      }
      case 'claw': if (s) { F.claws(s.x, s.y, s.z, s.yaw, !!e[3]); S.claw(!!e[3], false, s.x, s.y + 1.4, s.z); this._emote(s, e[3] ? 'beast_punch' : 'beast_swipe'); } break;
      case 'bslam': F.quake(e[3], e[4], e[5], e[6], true); shake(e[3], e[4], e[5], e[6], 1); this._emote(s, 'beast_punch'); break;
      case 'rocket': if (!mine) { F.rocket(e[3], e[4], e[5], e[6], e[7], e[8], HEROES.vulcan.base.rocketSpeed, team, null); S.rocket(false, e[3], e[4], e[5]); } break;
      case 'barrage': {
        if (!P) break;
        F.barrage(P, e[3]);
        if (!mine && e[3].some((k) => k[0] === 0 && k[1] === net.id)) g.notice('警告', '被导弹锁定', '立刻找掩体', { cls: 'bad', sound: 3 });
        break;
      }
      case 'turret': F.built(e[3], e[7]); S.build(e[4], e[5], e[6]); this._emote(s, 'swing_down'); break;
      case 'emp': if (P) { g.fx.grenade(P.x, P.y + 1.5, P.z, e[3], e[4], e[5], e[6]); this._emote(s, 'swing_side'); } break;
      case 'empx': {
        F.empBurst(e[3], e[4], e[5], e[6]); shake(e[3], e[4], e[5], e[6], 0.5);
        for (const t of e[7] || []) { F.empTanks.set(t, net.serverTime + e[8]); if (g.tankctl.active && g.tankctl.id === t) g.notice('电磁脉冲', '坦克瘫痪', `${Math.round(e[8])} 秒内无法行驶和开火`, { cls: 'bad', sound: 3 }); }
        break;
      }
      case 'droneend': if (e[3] === 2) F.wreck(e[5], e[6], e[7], false); break;          // (detonated: the blast comes as an explosion of its own)
      case 'devx': F.wreck(e[5], e[6], e[7], e[3] === 0); break;
      case 'cloak': if (P) { F.shimmer(P.x, P.y, P.z, !!e[3]); S.cloak(!!e[3], ...here(P.x, P.y + 1, P.z)); } break;
      case 'blink': F.blink(e[3], e[4], e[5], e[6], e[7], e[8], team); S.blink(...here(e[6], e[7] + 1, e[8])); break;
      case 'mark': {
        if (team === net.team) { F.mark(id, e[3], e[4], e[5], e[6], e[7], team); if (e[3]) S.markHit(...here(e[4], e[5] + 1, e[6])); }
        else if (e[3] === net.id) g.notice('警告', '你被影袭标记', '幽影随时会出现在你身后', { cls: 'bad', sound: 3 });
        break;
      }
      case 'markgo': F.unmark(id); F.blink(e[3], e[4], e[5], e[6], e[7], e[8], team); S.blink(...here(e[6], e[7] + 1, e[8])); break;
    }
  }

  // something was done to the local player: ['hz', what, …]
  _status(e) {
    const g = this.g, pl = g.player;
    switch (e[1]) {
      case 'hero':
        if (e[3]) { g.pendingHero = e[2]; g.notice('更换角色', (HEROES[e[2]] || {}).name || e[2], '下次重新部署时生效', { sound: 2 }); }
        else { g.pendingHero = null; g.setHero(e[2]); }
        break;
      case 'silence': g.kit.silenceT = e[2]; this.snd.silenced(); g.notice('电磁脉冲', '技能被封锁', `${Math.round(e[2])} 秒内无法使用技能`, { cls: 'bad', sound: 3 }); break;
      case 'slow': pl.slowK = 1 - e[2]; pl.slowT = e[3]; break;
      case 'push': pl.vel.x += e[2]; pl.vel.z += e[3]; pl.vel.y = Math.max(pl.vel.y, e[4]); pl.onGround = false; pl.addShake(0.5); break;
    }
  }
  /** the wrench mended something (the server's answer to the swing) */
  repaired() { const p = this.g.gfx.camera, d = this.g.tmpV; p.getWorldDirection(d); const x = p.position.x + d.x * 1.6, y = p.position.y + d.y * 1.6 - 0.2, z = p.position.z + d.z * 1.6; this.snd.repair(); for (let i = 0; i < 7; i++) this.g.fx.glow.emit(x, y, z, (Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5, 0.2 + Math.random() * 0.25, 0.07, 0.02, 3.2, 2.4, 1.0, 1, 2, 12, 1, 0.001); }

  // ------------------------------------------------------------------ every frame / leaving
  update(dt, cam) {
    const g = this.g, pl = g.player, m = this.me;
    if (g.tankctl.active) { const t = g.tankctl.s; m.x = t.x; m.y = t.y; m.z = t.z; m.yaw = t.yaw; } else { m.x = pl.pos.x; m.y = pl.pos.y; m.z = pl.pos.z; m.yaw = pl.yaw; }
    for (let i = this.beacons.length - 1; i >= 0; i--) if (g.time > this.beacons[i].until) this.beacons.splice(i, 1);
    this.fx.update(dt, cam);
  }
  reset() { this.barriers.clear(); this.beacons.length = 0; this.fx.reset(); this.snd.stopAll(); this.ui.reset(); }
}

// ---------------------------------------------------------------------- overlays of the player's own hero
// The rifle scope, the drone's camera frame and the tint of the cloak. Built here (not in index.html) so that the page works
// with or without this module; styled in css/heroes.css. Each call says what is shown right now; nothing else is kept.
const el = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
export class HeroUi {
  constructor() {
    const hud = document.getElementById('hud'), first = document.getElementById('markers');
    this.cloakEl = el('<div id="fx-cloak"></div>');
    this.scopeEl = el(`<div id="hero-scope"><div class="hs-lens"><svg viewBox="-500 -500 1000 1000" preserveAspectRatio="xMidYMid meet">
      <g stroke="currentColor" fill="none" stroke-width="1.6"><path d="M-500 0H-22M22 0H500M0 -500V-22M0 22V500"/><path d="M-500 0H-190M190 0H500M0 190V500" stroke-width="6"/>
      <path d="M-120 -7V7M-80 -5V5M-40 -5V5M40 -5V5M80 -5V5M120 -7V7M-7 40H7M-9 80H9M-11 120H11M-13 160H13" stroke-width="1.4"/></g>
      <circle r="1.8" fill="currentColor"/><g class="hs-nums" fill="currentColor"><text x="16" y="44">1</text><text x="18" y="84">2</text><text x="20" y="124">3</text><text x="22" y="164">4</text></g></svg></div>
      <div class="hs-read"><b class="hs-zoom"></b><span class="hs-range"></span></div>
      <div class="hs-breath"><small>屏息 <kbd>SHIFT</kbd></small><i><u></u></i></div><div class="hs-pierce">贯穿弹已上膛</div><div class="hs-hint"><kbd>滚轮</kbd>切换倍率</div></div>`);
    this.droneEl = el(`<div id="hero-drone"><i class="hd-c tl"></i><i class="hd-c tr"></i><i class="hd-c bl"></i><i class="hd-c br"></i><div class="hd-pip"><i></i><i></i></div>
      <div class="hd-top"><b>FPV</b><span>自爆无人机 · 信号正常</span></div>
      <div class="hd-bat"><small>电量</small><i><u></u></i><em></em></div><div class="hd-data"><span class="hd-dist"></span><span class="hd-speed"></span></div>
      <div class="hd-keys"><kbd>LMB</kbd>引爆 <kbd>空格</kbd>升 <kbd>C</kbd>降 <kbd>F</kbd>放弃</div></div>`);
    for (const e of [this.cloakEl, this.scopeEl, this.droneEl]) { e.style.display = 'none'; if (hud) hud.insertBefore(e, first); }
    const q = (r, s) => r.querySelector(s);
    this.lens = q(this.scopeEl, '.hs-lens'); this.zoomEl = q(this.scopeEl, '.hs-zoom'); this.rangeEl = q(this.scopeEl, '.hs-range'); this.breathEl = q(this.scopeEl, '.hs-breath'); this.breathFill = q(this.scopeEl, '.hs-breath u'); this.pierceEl = q(this.scopeEl, '.hs-pierce');
    this.batFill = q(this.droneEl, '.hd-bat u'); this.batNum = q(this.droneEl, '.hd-bat em'); this.distEl = q(this.droneEl, '.hd-dist'); this.speedEl = q(this.droneEl, '.hd-speed');
    this.v = {};
  }
  _set(k, v, f) { if (this.v[k] !== v) { this.v[k] = v; f(v); } }
  _show(k, e, on) { this._set(k, !!on, (v) => { e.style.display = v ? '' : 'none'; }); }

  /** The scope picture. ax / ay: where the rifle points relative to the middle of the screen (radians): the reticle sways, the camera does not. */
  scope(on, zoom, ax = 0, ay = 0, fovDeg = 20, range = -1, breath = 1, hold = false, pierce = false) {
    this._show('scope', this.scopeEl, on);
    if (!on) return;
    const f = innerHeight / 2 / Math.tan((fovDeg * DEG) / 2);
    this.lens.style.transform = `translate(${(Math.tan(ax) * f).toFixed(1)}px, ${(-Math.tan(ay) * f).toFixed(1)}px)`;
    this._set('zoom', zoom, (v) => { this.zoomEl.textContent = v + '×'; });
    this._set('range', range < 0 ? -1 : Math.round(range), (v) => { this.rangeEl.textContent = v < 0 ? '— — 米' : v + ' 米'; });
    this._set('breath', Math.round(clamp(breath, 0, 1) * 50), (v) => { this.breathFill.style.transform = `scaleX(${v / 50})`; });
    this._set('hold', !!hold, (v) => this.breathEl.classList.toggle('on', v));
    this._set('low', breath < 0.25, (v) => this.breathEl.classList.toggle('low', v));
    this._set('pierce', !!pierce, (v) => this.pierceEl.classList.toggle('on', v));
  }
  drone(on, frac = 1, dist = 0, speed = 0) {
    this._show('drone', this.droneEl, on);
    if (!on) return;
    this._set('bat', Math.round(clamp(frac, 0, 1) * 100), (v) => { this.batFill.style.transform = `scaleX(${v / 100})`; this.batNum.textContent = v + '%'; this.droneEl.classList.toggle('low', v < 25); });
    this._set('dist', Math.round(dist), (v) => { this.distEl.textContent = `距离 ${v} 米`; });
    this._set('speed', Math.round(speed), (v) => { this.speedEl.textContent = `速度 ${v} 米/秒`; });
  }
  cloak(on, frac = 1) {
    this._show('cloak', this.cloakEl, on);
    if (on) this._set('cloakK', frac < 0.2 ? 1 : 0, (v) => this.cloakEl.classList.toggle('ending', !!v));
  }
  reset() { this.scope(false); this.drone(false); this.cloak(false); }
}
