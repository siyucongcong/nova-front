// The kits of the six heroes (see kit.js for what a kit is). Each one is what the local player does with that hero: the
// weapon's own handling and the abilities on Q / E / F. The server's side of every ability is in server/heroes.js, and the
// numbers come from the hero's stats (shared/heroes.js + talents), so nothing here repeats a number from the design.
import * as THREE from 'three';
import { TANK, FLAG } from '/shared/config.js';
import { clamp, damp } from '/shared/util.js';
import { Kit, Charges, heroShot, aimPoint, soldierHit, DEG, r1, r2 } from './kit.js';
import { rayTank, doorUV } from './player.js';
import { makeView, makeBeastView } from '../gfx/heroview.js';
import { comfort } from '../comfort.js';

const GRAV = 20;                                   // the player's gravity (player.js)
const NOBRASS = Object.freeze({ noBrass: true }), LEFT = Object.freeze({ left: true });
const _v = new THREE.Vector3(), _f = new THREE.Vector3();
const fwdOf = (cam) => _f.set(0, 0, -1).applyQuaternion(cam.quaternion);
const enemy = (e, net) => e.id !== net.id && e.team !== net.team && !!(e.flags & FLAG.ALIVE) && !(e.flags & FLAG.INTANK);
const shift = (input) => input.down('ShiftLeft') || input.down('ShiftRight');

class VanguardKit extends Kit {
  constructor(game, id, team) { super(game, id); this.view = makeView(game, id, team); this.views.push(this.view); }
}

// ================================================================== 猎隼 — bolt-action rifle, scope, beacon, grapple, piercing round
class FalconKit extends Kit {
  constructor(game, id, team) {
    super(game, id);
    this.view = makeView(game, id, team); this.views.push(this.view);
    this.zi = 1; this.breath = 4; this.winded = 0; this.restT = 0; this.swayT = Math.random() * 9; this.ax = 0; this.ay = 0; this.scoped = false; this.holding = false;
    this.bolt = -1; this.boltDur = 1; this.pierceT = 0; this.pierceN = 0; this.grap = null; this.letGo = false; this.stillT = 0; this.camo = false; this.sentZ = 0; this.rangeT = 0; this.range = 0;
    this.viewState = { bolt: -1 };
  }
  get zooms() { const z = this.weapon.zooms; return this.st.zoomMax >= 12 ? [...z, 12] : z; }
  get zoom() { const z = this.zooms; return z[Math.min(this.zi, z.length - 1)]; }
  adsFov(base) { return (2 * Math.atan(Math.tan((base * DEG) / 2) / this.zoom)) / DEG; }
  interval(pl) { return (60 / this.weapon.rpm) * Math.max(0.4, this.st.boltMult); }
  spawn(pl) { super.spawn(pl); this.breath = this.st.breath; this.winded = 0; this.pierceN = 0; this.pierceT = 0; this.bolt = -1; this.camo = false; this.sentZ = 0; this._drop(); }
  dead() { this._drop(); }
  stow() { this._drop(); }
  _drop() { this.grap = null; this.scoped = false; this.H.fx.ownRope(null); this.H.ui.scope(false); }

  frame(dt, pl, cam, input) {
    this.tick(dt);
    const st = this.st, g = this.g, H = this.H, zs = this.zooms, speed = Math.hypot(pl.vel.x, pl.vel.z);
    this.letGo = input.pressed('Space');
    // ---- the scope: the wheel changes the magnification, Shift holds the breath
    if (this.zi >= zs.length) this.zi = zs.length - 1;
    if (pl.ads && input.wheel) { const z = clamp(this.zi - Math.sign(input.wheel), 0, zs.length - 1); if (z !== this.zi) { this.zi = z; H.snd.click(); } }
    const zoom = zs[this.zi], was = this.scoped;
    this.scoped = pl.ads && this.view.adsT > 0.9;
    if (this.scoped && !was) H.snd.click(0.7);
    const z = pl.ads ? zoom : 0;
    if (z !== this.sentZ) { this.sentZ = z; g.net.send({ t: 'ha', a: 'scope', z }); }           // (8x and up glints: the server sets the bit)
    const hold = this.scoped && shift(input) && this.winded <= 0 && this.breath > 0;
    if (hold) { this.breath -= dt; this.restT = 1; if (this.breath <= 0) { this.breath = 0; this.winded = 2.5; H.snd.gasp(); } }
    else { this.restT -= dt; if (this.restT <= 0) this.breath = Math.min(st.breath, this.breath + dt * 0.9); }
    if (this.winded > 0) this.winded -= dt;
    this.holding = hold;
    this.swayT += dt;
    const A = 0.0034 * st.swayMult * (hold ? 0.07 : 1) * (this.winded > 0 ? 1.9 : 1) * (1 + Math.min(1, speed / 3) * 1.8) * (pl.crouch ? 0.7 : 1), t = this.swayT;
    this.ax = damp(this.ax, this.scoped ? A * (Math.sin(t * 0.83) + 0.45 * Math.sin(t * 2.1 + 1.3)) : 0, 10, dt);
    this.ay = damp(this.ay, this.scoped ? A * (0.8 * Math.sin(t * 1.17 + 2) + 0.4 * Math.sin(t * 2.7)) : 0, 10, dt);
    if (this.scoped) { this.rangeT -= dt; if (this.rangeT <= 0) { this.rangeT = 0.12; const r = aimPoint(g, cam, this.weapon.range); this.range = r.kind === -1 ? -1 : r.t; } }
    H.ui.scope(this.scoped, zoom, this.ax, this.ay, this.adsFov(comfort.vfov), this.range, this.breath / st.breath, hold, this.pierceN > 0);

    // ---- Q: the beacon goes where the crosshair points
    if (input.pressed('KeyQ') && this.can('beacon')) {
      const r = aimPoint(g, cam, st.beaconRange), x = r.x, y = r.y, z2 = r.z;
      this.cast('beacon', st.beaconCd, { x: r1(x), y: r1(y), z: r1(z2) });
      const m = this.view.muzzleWorld(_v, cam); g.fx.tracer(m.x, m.y, m.z, x, y, z2, null); H.snd.launch();
    }
    // ---- E: grapple
    if (input.pressed('KeyE') && this.can('grapple') && !this.grap && !pl.vault) {
      const O = cam.position, d = fwdOf(cam), h = g.world.raycast(O.x, O.y, O.z, d.x, d.y, d.z, st.grappleRange);
      if (!h) { H.snd.deny(); g.tip(`钩索够不着：要钩住 ${Math.round(st.grappleRange)} 米以内的表面`, 2); }
      else { const x = h.x, y = h.y, z2 = h.z, nx = h.nx, ny = h.ny, nz = h.nz; this.cast('grapple', st.grappleCd, { x: r1(x), y: r1(y), z: r1(z2) }); this._hook(pl, x, y, z2, nx, ny, nz); }
    }
    if (this.grap) { const G = this.grap, m = this.view.muzzleWorld(_v, cam); H.fx.ownRope(m.x - 0.05, m.y - 0.12, m.z, G.x, G.y, G.z); }
    // ---- F: one piercing round (two with the talent) for the next ten seconds
    if (input.pressed('KeyF') && this.can('pierce')) { this.cast('pierce', st.pierceCd); this.pierceT = st.pierceWindow; this.pierceN = st.pierceShots; H.snd.arm(); }
    if (this.pierceT > 0) { this.pierceT -= dt; if (this.pierceT <= 0) this.pierceN = 0; }
    // ---- talent: crouched and still for two seconds = camouflaged
    if (st.camo) {
      this.stillT = pl.crouch && speed < 0.3 && pl.sinceShot > 3 ? this.stillT + dt : 0;
      const on = this.stillT > 2;
      if (on !== this.camo) { this.camo = on; g.net.send({ t: 'ha', a: 'camo', on: on ? 1 : 0 }); }
    }
    // ---- the bolt
    if (this.bolt >= 0) { const b0 = this.bolt; this.bolt += dt / this.boltDur; if (b0 < 0.16 && this.bolt >= 0.16) H.snd.bolt(); if (this.bolt >= 1) this.bolt = -1; }
    this.viewState.bolt = this.bolt;
  }

  // Where the rope takes him: onto whatever he hooked. A wall whose top is within reach above the hook: up to the edge and over it.
  _hook(pl, x, y, z, nx, ny, nz) {
    const W = this.g.world, pts = [];
    if (ny > 0.6) pts.push([x, y + 0.15, z]);
    else {
      const lx = x - nx * 0.75, lz = z - nz * 0.75, ox = x + nx * 0.6, oz = z + nz * 0.6, top = W.groundAt(lx, lz, y + 3.2, 0);
      if (top > y - 0.3 && top - y < 3.2 && W.ceilingAt(lx, lz, top + 0.1) - top > 1.9 && W.los(ox, top + 1, oz, lx, top + 1, lz)) pts.push([ox, top + 0.3, oz], [lx, top + 0.12, lz]);
      else pts.push([ox, y - 1.0, oz]);
    }
    this.grap = { x, y, z, pts, i: 0, t: 0, stuck: 0, last: null };
    pl.onGround = false; pl.crouch = false; pl.reloadT = -1; this.H.snd.grapple();
  }
  move(dt, pl, wx, wz, maxSp) {
    const G = this.grap;
    if (!G) return false;
    const p = pl.pos, v = pl.vel, st = this.st, w = G.pts[G.i], dx = w[0] - p.x, dy = w[1] - p.y, dz = w[2] - p.z, d = Math.hypot(dx, dy, dz) || 0.001;
    G.t += dt;
    if (G.last) { const moved = Math.hypot(p.x - G.last[0], p.y - G.last[1], p.z - G.last[2]); G.stuck = moved < st.grappleSpeed * dt * 0.2 && G.t > 0.25 ? G.stuck + dt : 0; }
    G.last = [p.x, p.y, p.z];
    const there = d < 0.75, lastLeg = G.i >= G.pts.length - 1;
    if (there && !lastLeg) { G.i++; return this.move(dt, pl, wx, wz, maxSp); }
    if (there || G.t > 3.2 || G.stuck > 0.22 || (this.letGo && G.t > 0.12)) {
      // let go: over the edge he keeps a little of the pull, anywhere else he swings on with what he had
      if (there) v.set((dx / d) * 2.5, 1.5, (dz / d) * 2.5); else { v.multiplyScalar(0.55); v.y = Math.max(v.y, 4.2); }
      this.grap = null; this.letGo = false; this.H.fx.ownRope(null);
      return false;
    }
    const sp = Math.min(st.grappleSpeed, 9 + G.t * 70, d / dt);
    v.set((dx / d) * sp, (dy / d) * sp, (dz / d) * sp);
    pl.onGround = false;
    return true;
  }

  shoot(cam, pl) {
    const cfg = this.weapon, a = this.view.adsT;
    if (this.pierceN > 0 && this.pierceT > 0) this._pierce(cam, pl);
    else heroShot(this, pl, cam, { spread: this.scoped ? pl.spread : Math.max(pl.spread, cfg.hipSpread * (1 - a * a)), ax: this.ax, ay: this.ay, view: NOBRASS, shake: 0.32, flash: 130 });
    this.boltDur = this.interval(pl) * 0.82; this.bolt = pl.ammo > 0 ? 0 : -1; this.stillT = 0;
  }
  // The piercing round: through one wall of up to pierceWall metres and through everybody on the line, until it meets a
  // second wall or a tank.
  _pierce(cam, pl) {
    const g = this.g, { net, fx, hud, world: W } = g, cfg = this.weapon, O = cam.position, H = this.H;
    pl.ammo--; pl.sinceShot = 0;
    const d = _f.set(this.ax, this.ay, -1).normalize().applyQuaternion(cam.quaternion), ox = O.x, oy = O.y, oz = O.z, dx = d.x, dy = d.y, dz = d.z;
    const msg = { t: 'hf', p: 1 };
    let tEnd = cfg.range, tk = -1;
    const h = W.raycast(ox, oy, oz, dx, dy, dz, cfg.range);
    if (h) {
      const t0 = h.t, o0 = h.o, fitting = !!o0 && (o0.door !== undefined || o0.win !== undefined);
      tEnd = t0;
      fx.impact(h.x, h.y, h.z, h.nx, h.ny, h.nz, h.k, !fitting);
      if (o0 && o0.door !== undefined) { msg.d = o0.door; msg.du = doorUV(W.doors[o0.door], h.x, h.y, h.z); }
      if (o0 && o0.win !== undefined) { msg.g = o0.win; msg.gu = doorUV(W.windows[o0.win], h.x, h.y, h.z); }
      if (o0) {
        // does the wall end within reach? Look back at it from the far side.
        const far = t0 + cfg.pierceWall + 0.05, back = W.raycast(ox + dx * far, oy + dy * far, oz + dz * far, -dx, -dy, -dz, cfg.pierceWall + 0.04);
        if (back) {
          const exit = far - back.t + 0.03, ex = ox + dx * exit, ey = oy + dy * exit, ez = oz + dz * exit;
          fx.impact(ex, ey, ez, dx, dy, dz, back.k, false);
          const h2 = W.raycast(ex, ey, ez, dx, dy, dz, cfg.range - exit);
          if (h2) { tEnd = exit + h2.t; fx.impact(h2.x, h2.y, h2.z, h2.nx, h2.ny, h2.nz, h2.k, true); } else tEnd = cfg.range;
        }
      }
    }
    for (const t of net.tanks.values()) { if (!t.alive || t.team === net.team) continue; const tt = rayTank(ox, oy, oz, dx, dy, dz, g.tankState(t)); if (tt >= 0 && tt < tEnd) { tEnd = tt; tk = t.id; } }
    const hits = [];
    let head = false;
    for (const e of net.soldiers.values()) {
      if (!enemy(e, net)) continue;
      const k = soldierHit(e, ox, oy, oz, dx, dy, dz);
      if (!k || k.t > tEnd) continue;
      hits.push([e.id, k.zone]); if (k.zone === 1) head = true;
      fx.bodyHit(ox + dx * k.t, oy + dy * k.t, oz + dz * k.t);
      if (hits.length >= 8) break;
    }
    const ex = ox + dx * tEnd, ey = oy + dy * tEnd, ez = oz + dz * tEnd;
    msg.e = [r1(ex), r1(ey), r1(ez)];
    if (hits.length) { msg.h = hits; hud.hitmarker(head, false); }
    if (tk >= 0) { msg.tk = tk; g.audio.impact(ex, ey, ez, true); }
    net.send(msg);
    const m = this.view.muzzleWorld(_v, cam);
    H.fx.beam(m.x, m.y, m.z, ex, ey, ez);
    H.snd.shot('pierce', true); this.view.fire(NOBRASS); fx.flash(m.x, m.y, m.z, 260, 0.08, 0x9fd8ff);
    pl.kickP += cfg.recoilV * 1.5 * DEG; pl.shake = Math.max(pl.shake, 0.5);
    if (--this.pierceN <= 0) this.pierceT = 0;
  }

  abilities(pl) {
    const st = this.st;
    return {
      beacon: this.slot('beacon', st.beaconCd), grapple: this.slot('grapple', st.grappleCd, this.grap ? { active: true } : null),
      pierce: this.slot('pierce', st.pierceCd, this.pierceN > 0 ? { active: true, time: this.pierceT, timeMax: st.pierceWindow } : null), knife: this.meleeSlot(pl),
    };
  }
  resource() { return { label: this.camo ? '屏息 · 伪装中' : this.winded > 0 ? '屏息 · 喘息' : '屏息', v: this.breath / this.st.breath, warn: this.winded > 0 }; }
}

// ================================================================== 狂兽 — pump shotgun; rage; roar, pounce, the beast
class RavagerKit extends Kit {
  constructor(game, id, team) {
    super(game, id);
    this.gunView = this.view = makeView(game, id, team); this.beastView = makeBeastView(game, team);
    this.views.push(this.gunView); if (this.beastView) this.views.push(this.beastView);
    this.rage = 0; this.beast = false; this.claw = { t: -1, side: 1, heavy: false }; this.clawCd = 0; this.clawN = 0; this.clawAt = -9; this.slam = -1; this.roar = -1; this.leap = -1; this.pouncing = 0;
    this.pump = -1; this.pumpIn = 0; this.loadK = 0; this.shellIn = false;
    this.viewState = { pump: -1, shell: -1, loading: 0, claw: this.claw, slam: -1, roar: -1, leap: -1 };
  }
  spawn(pl) { super.spawn(pl); this.setBeast(false); this.pouncing = 0; this.clawCd = 0; this.pump = -1; this.pumpIn = 0; this.shellIn = false; }
  dead() { this.setBeast(false); this.pouncing = 0; }
  dispose() { this.setBeast(false); super.dispose(); }
  setBeast(on) {
    if (on === this.beast) return;
    const g = this.g, pl = g.player;
    this.beast = on; this.noAds = this.noMelee = this.noTank = this.noGun = on; this.eyeUp = on ? 0.42 : 0; this.jump = on ? this.st.beastJump : 1; this.cross = on;
    pl.reloadT = -1; this.claw.t = -1; this.slam = -1; this.shellIn = false;
    const next = on && this.beastView ? this.beastView : this.gunView;
    if (g.view !== next && g.view === this.view) { g.view.setVisible(false); g.view = next; next.setVisible(pl.alive && !g.tankctl.active); }
    this.view = next;
  }
  hr(v) { this.rage = v; }
  onEvent(what, e) {
    if (what === 'beast') this.setBeast(!!e[3]);
    else if (what === 'undying') this.g.notice('不死狂怒', '致命一击被挡下', '已变回人形 · 生命回复 35%', { cls: 'gold', sound: 0 });
  }
  speedMult() { return this.beast ? this.st.beastSpeed : 1; }
  step() { if (!this.beast) return false; this.H.snd.beastStep(); return true; }
  viewReload() { return -1; }

  frame(dt, pl, cam, input) {
    this.tick(dt);
    const st = this.st, g = this.g, vs = this.viewState;
    if (input.pressed('KeyQ') && this.can('roar')) { this.cast('roar', st.roarCd); this.roar = 0; }
    if (input.pressed('KeyE') && this.can('pounce') && !this.pouncing && !pl.vault) {
      // a leap along the view: further and flatter looking level, higher looking up
      this.cast('pounce', st.pounceCd);
      const R = this.beast ? st.pounceBeastRange : st.pounceRange, up = clamp(pl.pitch, -0.35, 0.7);
      const T = (this.beast ? 0.92 : 0.74) * (1 + Math.max(0, up) * 0.55), vh = Math.min(27, (R / T) * (up < 0 ? Math.cos(up * 1.6) : 1));
      pl.vel.set(-Math.sin(pl.yaw) * vh, (GRAV * T) / 2, -Math.cos(pl.yaw) * vh); pl.onGround = false; pl.crouch = false; pl.pos.y += 0.05; pl.reloadT = -1; pl.fovKick = 10;
      this.pouncing = 0.001; this.leap = 0;
    }
    if (this.pouncing > 0) { this.pouncing += dt; if (this.pouncing > 3.6) this.pouncing = 0; }
    if (input.pressed('KeyF') && this.silenceT <= 0 && !(this.cd.beastKey > 0)) {
      if (this.beast || this.rage >= st.rageNeed - 0.5) { this.cd.beastKey = 0.6; g.net.send({ t: 'ha', a: 'beast' }); }
      else { this.H.snd.deny(); g.tip(`怒气不足：需要 ${st.rageNeed} 点才能变身`, 2); }
    }
    // what the hands are doing (read by the views)
    const c = this.claw;
    if (c.t >= 0) { c.t += dt / (c.heavy ? 0.62 : 0.46); if (c.t >= 1) c.t = -1; }
    if (this.slam >= 0) { this.slam += dt / 0.7; if (this.slam >= 1) this.slam = -1; }
    if (this.roar >= 0) { this.roar += dt / 1.2; if (this.roar >= 1) this.roar = -1; }
    if (this.leap >= 0) { this.leap += dt / 0.8; if (this.leap >= 1) this.leap = -1; }
    if (this.pumpIn > 0) { this.pumpIn -= dt; if (this.pumpIn <= 0) { this.pump = 0; this.H.snd.pump(); } }
    if (this.pump >= 0) { this.pump += dt / 0.42; if (this.pump >= 1) this.pump = -1; }
    this.loadK = damp(this.loadK, pl.reloadT >= 0 ? 1 : 0, 12, dt);
    this.clawCd -= dt;
    vs.pump = this.pump; vs.shell = pl.reloadT >= 0 ? pl.reloadT / pl.reloadDur : -1; vs.loading = this.loadK; vs.slam = this.slam; vs.roar = this.roar; vs.leap = this.leap;
  }
  onLand(impact, pl) {
    if (!this.pouncing) return;
    this.pouncing = 0;
    pl.sendNow(); this.g.net.send({ t: 'ha', a: 'land' });        // the server strikes around where it has him: tell it first
  }

  gun(dt, pl, cam, input, canFire) {
    if (this.beast) { this._claws(pl, cam, input); return; }
    // shells go in one at a time; the trigger stops the loading
    if (pl.reloadT >= 0 && input.btnPressed[0] && pl.ammo > 0) { pl.reloadT = -1; this.shellIn = false; pl.fireCd = Math.max(pl.fireCd, 0.28); this.pumpIn = 0.05; return; }
    super.gun(dt, pl, cam, input, canFire);
  }
  shoot(cam, pl) { heroShot(this, pl, cam, { view: NOBRASS, shake: 0.4, flash: 150 }); this.pumpIn = 0.16; }
  reload(dt, pl) {
    pl.reloadT += dt;
    const k = pl.reloadT / pl.reloadDur;
    if (!this.shellIn && k >= 0.5) { this.shellIn = true; pl.ammo = Math.min(pl.magSize, pl.ammo + 1); this.H.snd.shell(); }
    if (k >= 1) { this.shellIn = false; if (pl.ammo >= pl.magSize) { pl.reloadT = -1; this.pumpIn = 0.1; } else pl.reloadT = 0; }
    return true;
  }

  // The beast: LMB rakes everything in front (every third blow is the heavy one), RMB smashes the ground.
  _claws(pl, cam, input) {
    const st = this.st, g = this.g, { net, fx, hud, world: W } = g, H = this.H, p = pl.pos;
    if (input.btnPressed[2] && this.can('bslam') && pl.onGround) { this.cast('bslam', st.bslamCd); this.slam = 0; this.clawCd = Math.max(this.clawCd, 0.5); return; }
    if (!input.buttons[0] || this.clawCd > 0) return;
    this.clawCd = st.clawRate;
    if (g.time - this.clawAt > 1.6) this.clawN = 0;
    this.clawAt = g.time;
    const heavy = ++this.clawN >= 3;
    if (heavy) this.clawN = 0;
    const c = this.claw; c.t = 0; c.heavy = heavy; c.side = -c.side;
    const fwx = -Math.sin(pl.yaw), fwz = -Math.cos(pl.yaw), cosA = Math.cos(st.clawArc * DEG), ey = p.y + 1.5;
    const ids = [], tanks = [], m = { t: 'ha', a: 'claw' };
    for (const e of net.soldiers.values()) {
      if (!enemy(e, net)) continue;
      const dx = e.x - p.x, dz = e.z - p.z, dy = e.y - p.y, d = Math.hypot(dx, dz);
      if (Math.hypot(d, dy) > st.clawRange || Math.abs(dy) > 2.6) continue;
      if (d > 0.7 && (dx * fwx + dz * fwz) / d < cosA) continue;
      if (!W.los(p.x, ey, p.z, e.x, e.y + 1.0, e.z)) continue;
      ids.push(e.id); fx.bodyHit(e.x, e.y + 1.1, e.z);
      if (ids.length >= 8) break;
    }
    for (const t of net.tanks.values()) {
      if (!t.alive || t.team === net.team) continue;
      const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz) || 1;
      if (d < st.clawRange + TANK.radius && (dx * fwx + dz * fwz) / d > 0.3 && tanks.length < 2) tanks.push(t.id);
    }
    const r = aimPoint(g, cam, st.clawRange);                 // a door or a shutter in the way goes to pieces
    if (r.door >= 0) m.d = r.door;
    if (r.win >= 0) m.g = r.win;
    if (ids.length) m.h = ids;
    if (tanks.length) m.k = tanks;
    net.send(m);
    H.snd.claw(heavy, true);
    if (ids.length || tanks.length) { hud.hitmarker(false, false); pl.shake = Math.max(pl.shake, heavy ? 0.5 : 0.26); H.snd.clawHit(heavy, tanks.length > 0); }
    else if (r.kind >= 0 && r.t < st.clawRange) { fx.impact(r.x, r.y, r.z, r.nx, r.ny, r.nz, r.kind, false); pl.shake = Math.max(pl.shake, 0.14); }
  }

  abilities(pl) {
    const st = this.st, b = this.beast, off = this.silenceT > 0;
    return {
      roar: this.slot('roar', st.roarCd), pounce: this.slot('pounce', st.pounceCd, this.pouncing ? { active: true } : null),
      beast: b ? { active: true, meter: this.rage / st.rageMax, time: this.rage, timeMax: st.rageMax } : { meter: this.rage / st.rageMax, need: st.rageNeed / st.rageMax, blocked: off },
      claw: { hidden: !b, cd: Math.max(0, this.clawCd), cdMax: st.clawRate }, bslam: this.slot('bslam', st.bslamCd, { hidden: !b }), knife: this.meleeSlot(pl),
    };
  }
  resource() { const st = this.st; return { label: this.beast ? '怒气 · 兽形' : '怒气', v: this.rage / st.rageMax, hot: this.beast || this.rage >= st.rageNeed }; }
}

// ================================================================== 火神 — rotary gun, shoulder rockets, barrier, missile salvo
class VulcanKit extends Kit {
  constructor(game, id, team) {
    super(game, id);
    this.view = makeView(game, id, team); this.views.push(this.view);
    this.spin = 0; this.on = false; this.trig = false; this.fireT = 0; this.rockets = new Charges(); this.cross = true;
    this.viewState = { spin: 0, firing: false, reload: -1 };
  }
  spawn(pl) { super.spawn(pl); this.rockets.reset(this.st.rocketCharges); this.spin = 0; this.fireT = 0; this._report(false); }
  dead() { this.stow(); }
  stow() { this.spin = 0; this.trig = false; this.viewState.firing = false; this.viewState.spin = 0; this._report(false); this.H.snd.loop('spin', 0); }
  _report(on) { if (on !== this.on) { this.on = on; this.g.net.send({ t: 'ha', a: 'spin', on: on ? 1 : 0 }); } }
  speedMult() { return this.trig && this.spin > 0.2 ? this.st.fireMove : 1; }
  viewReload() { return -1; }
  interval() { const cfg = this.weapon; return 60 / cfg.rpm / (this.st.storm && this.fireT > cfg.stormAfter ? cfg.stormRate : 1); }
  spread(pl, base, speed) {
    if (!pl.ads && !pl.crouch) return base;        // braced: the right button, or simply crouching
    const cfg = this.weapon;
    return cfg.adsSpread * (1 - this.st.braceSpread) + (pl.onGround ? Math.min(1, speed / 5) * cfg.moveSpread * 0.25 : cfg.airSpread) + pl.bloom * 0.35;
  }

  frame(dt, pl, cam, input) {
    this.tick(dt);
    const st = this.st, cfg = this.weapon, g = this.g, H = this.H, net = g.net, vs = this.viewState;
    this.rockets.tick(dt, st.rocketCharges, st.rocketCd);
    // the barrels turn while either button is held; rounds leave once they are up to speed
    const held = input.buttons[0] || input.buttons[2];
    const want = held && pl.reloadT < 0 && pl.meleeT < 0 && pl.ammo > 0 && !pl.vault;
    this.spin = clamp(this.spin + (want ? dt / (cfg.spinUp * Math.max(0.2, st.spinMult)) : -dt / cfg.spinDown), 0, 1);
    this._report(want);
    this.trig = input.buttons[0];
    this.noSprint = held || this.spin > 0.5;
    H.snd.loop('spin', this.spin, this.st.storm && this.fireT > cfg.stormAfter ? 1.15 : 1);
    vs.spin = this.spin; vs.reload = pl.reloadT >= 0 ? pl.reloadT / pl.reloadDur : -1;

    if (input.pressed('KeyQ') && this.silenceT <= 0) {
      if (!this.rockets.take(st.rocketCd)) H.snd.deny();
      else {
        const r = aimPoint(g, cam, 300), tx = r.x, ty = r.y, tz = r.z;
        _v.set(0.3, -0.1, -0.35).applyQuaternion(cam.quaternion).add(cam.position);              // off the right shoulder
        const ox = _v.x, oy = _v.y, oz = _v.z;
        let dx = tx - ox, dy = ty - oy, dz = tz - oz;
        const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
        net.send({ t: 'ha', a: 'rocket', o: [r2(ox), r2(oy), r2(oz)], d: [+dx.toFixed(3), +dy.toFixed(3), +dz.toFixed(3)] });
        H.fx.rocket(ox, oy, oz, dx, dy, dz, st.rocketSpeed, net.team, (x, y, z, th) => net.send({ t: 'ha', a: 'rhit', x: r1(x), y: r1(y), z: r1(z), th: th >= 0 ? th : undefined }));
        H.snd.rocket(true); pl.shake = Math.max(pl.shake, 0.4); pl.kickP += 1.2 * DEG;
      }
    }
    if (input.pressed('KeyE') && this.can('barrier')) {
      // three metres ahead, or just in front of whatever is closer
      const p = pl.pos, fwx = -Math.sin(pl.yaw), fwz = -Math.cos(pl.yaw), h = g.world.raycast(p.x, p.y + 1.1, p.z, fwx, 0, fwz, 3.4), d = h ? Math.max(0.9, h.t - 0.45) : 3;
      const x = p.x + fwx * d, z = p.z + fwz * d;
      this.cast('barrier', st.barrierCd, { x: r1(x), y: r1(g.world.groundAt(x, z, p.y, 1.2)), z: r1(z), yaw: r2(pl.yaw) });
    }
    if (input.pressed('KeyF') && this.can('barrage')) {
      // everything in a cone around the crosshair, nearest to its middle first
      const O = cam.position, f = fwdOf(cam), fwx = f.x, fwy = f.y, fwz = f.z, cosC = Math.cos(22 * DEG), locks = [], tanks = [];
      for (const e of net.soldiers.values()) {
        if (!enemy(e, net) || H.hidden(e)) continue;
        const dx = e.x - O.x, dy = e.y + 1 - O.y, dz = e.z - O.z, d = Math.hypot(dx, dy, dz);
        if (d > st.barrageRange || d < 1) continue;
        const c = (dx * fwx + dy * fwy + dz * fwz) / d;
        if (c >= cosC && g.world.los(O.x, O.y, O.z, e.x, e.y + 1.2, e.z)) locks.push([c, e.id]);
      }
      for (const t of net.tanks.values()) {
        if (!t.alive || t.team === net.team) continue;
        const dx = t.x - O.x, dy = t.y + 1.3 - O.y, dz = t.z - O.z, d = Math.hypot(dx, dy, dz);
        if (d < st.barrageRange && (dx * fwx + dy * fwy + dz * fwz) / d >= cosC) tanks.push(t.id);
      }
      locks.sort((a, b) => b[0] - a[0]);
      const r = aimPoint(g, cam, st.barrageRange);
      this.cast('barrage', st.barrageCd, { s: locks.slice(0, Math.min(8, st.barrageCount)).map((k) => k[1]), k: tanks.slice(0, 4), x: r1(r.x), y: r1(r.y), z: r1(r.z) });
      H.snd.lock(locks.length + tanks.length);
    }
  }

  gun(dt, pl, cam, input, canFire) {
    const live = input.buttons[0] && pl.meleeT < 0 && canFire && this.spin >= 1 && pl.ammo > 0;
    this.fireT = live ? this.fireT + dt : 0; this.viewState.firing = live;
    if (!input.buttons[0] || pl.meleeT >= 0) return;
    if (pl.ammo <= 0 && pl.reloadT < 0) { if (input.btnPressed[0]) this.g.audio.dry(); pl._startReload(); return; }
    if (!live) { if (pl.fireCd < 0) pl.fireCd = 0; return; }
    let guard = 0;
    while (pl.fireCd <= 0 && pl.ammo > 0 && guard++ < 4) { heroShot(this, pl, cam, { shake: 0.035, flash: 40 }); pl.fireCd += this.interval(); }
  }

  abilities(pl) {
    const st = this.st;
    return {
      rocket: { charges: this.rockets.n, max: st.rocketCharges, cd: this.rockets.t, cdMax: st.rocketCd, blocked: this.silenceT > 0 },
      barrier: this.slot('barrier', st.barrierCd), barrage: this.slot('barrage', st.barrageCd), knife: this.meleeSlot(pl),
    };
  }
  resource() { return { label: this.spin >= 1 ? '枪管预热 · 全速' : '枪管预热', v: this.spin, hot: this.spin >= 1 }; }
}

// ================================================================== 铸匠 — SMG, sentry turret, EMP grenade, the drone he flies himself
const BLANK = Object.freeze({ dx: 0, dy: 0, wheel: 0, buttons: Object.freeze([false, false, false]), btnPressed: Object.freeze([false, false, false]), ctrlSafe: false, down: () => false, pressed: () => false });
class ForgeKit extends Kit {
  constructor(game, id, team) {
    super(game, id);
    this.view = makeView(game, id, team); this.views.push(this.view);
    this.turrets = []; this.drone = null; this.swarmT = 0; this.second = false; this.sendT = 0;
  }
  spawn(pl) { super.spawn(pl); this._endDrone(); this.swarmT = 0; }                // (the turrets stay where they are)
  dead() { this._endDrone(); }
  stow() { this._endDrone(); }
  input(raw) { return this.drone ? BLANK : raw; }
  onEvent(what, e) {
    const pl = this.g.player, p = pl.pos;
    if (what === 'turret') { if (!this.turrets.includes(e[3])) this.turrets.push(e[3]); }
    else if (what === 'devx') { if (e[3] === 0) this.turrets = this.turrets.filter((id) => id !== e[4]); }
    else if (what === 'drone') {
      this.drone = { id: e[3], x: p.x - Math.sin(pl.yaw) * 1.2, y: p.y + 1.7, z: p.z - Math.cos(pl.yaw) * 1.2, yaw: pl.yaw, pitch: 0, roll: 0, t: e[4], time: e[4], v: new THREE.Vector3(), age: 0, done: false };
      this.noGun = this.noMelee = this.noTank = this.noAds = true; pl.reloadT = -1;
      this.g.view.setVisible(false); this.H.fx.hideDev = e[3];
      this.g.hud.banner('自爆无人机', 'WASD 飞行 · 空格 / C 升降 · LMB 引爆 · F 放弃', 3);
    } else if (what === 'droneend') { const mine = this.drone && this.drone.id === e[4]; if (mine) { if (e[3] === 1 && this.st.swarm && !this.second) this.swarmT = 4; this._endDrone(); } }
  }
  _endDrone() {
    if (!this.drone) return;
    const g = this.g;
    this.drone = null; this.noGun = this.noMelee = this.noTank = this.noAds = false;
    g.view.setVisible(g.player.alive && !g.tankctl.active); this.H.fx.hideDev = -1; this.H.ui.drone(false); this.H.snd.loop('drone', 0);
  }

  frame(dt, pl, cam) {
    this.tick(dt);
    const g = this.g, input = g.input, st = this.st, H = this.H, net = g.net, W = g.world, D = this.drone;
    if (this.swarmT > 0) this.swarmT -= dt;
    if (!D) {
      if (input.pressed('KeyQ') && this.can('turret')) {
        // on the floor under the crosshair if there is one within reach, otherwise on the ground ahead
        const r = aimPoint(g, cam, st.turretPlace);
        let x = r.x, y = r.y, z = r.z;
        if (!(r.kind >= 0 && r.ny > 0.6 && !r.tank)) { const p = pl.pos, d = Math.max(1.2, Math.min(st.turretPlace, r.t) - 0.7); x = p.x - Math.sin(pl.yaw) * d; z = p.z - Math.cos(pl.yaw) * d; y = W.groundAt(x, z, p.y, 1.2); }
        this.cast('turret', st.turretCd, { x: r1(x), y: r1(y), z: r1(z), yaw: r2(pl.yaw) });
      }
      if (input.pressed('KeyE') && this.can('emp')) {
        const r = aimPoint(g, cam, st.empThrow), x = r.x, z = r.z, y = r.kind === -1 ? W.groundAt(r.x, r.z, r.y, 0) : r.y;      // thrown into the open it comes down
        this.cast('emp', st.empCd, { x: r1(x), y: r1(y), z: r1(z) });
      }
      if (input.pressed('KeyF') && this.silenceT <= 0 && !(this.cd.droneKey > 0)) {
        const again = this.swarmT > 0;
        if (again || this.can('drone')) { this.cd.droneKey = 0.8; this.second = again; this.swarmT = 0; if (!again) this.cd.drone = st.droneCd; net.send({ t: 'ha', a: 'drone' }); }
        else H.snd.deny();
      }
      return;
    }
    // ---- flying the drone: the mouse turns it, W/S along the view, A/D sideways, Space / C up and down
    D.age += dt; D.t -= dt;
    if (D.done) return;
    const sens = 0.0021 * g.settings.sens;
    D.yaw -= input.dx * sens; D.pitch = clamp(D.pitch - input.dy * sens * (g.settings.invertY ? -1 : 1), -1.35, 1.35);
    const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0), s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0), u = (input.down('Space') ? 1 : 0) - (input.down('KeyC') || (input.ctrlSafe && input.down('ControlLeft')) ? 1 : 0);
    const cp = Math.cos(D.pitch), sy = Math.sin(D.yaw), cy = Math.cos(D.yaw);
    _v.set(-sy * cp * f + cy * s * 0.7, Math.sin(D.pitch) * f + u * 0.6, -cy * cp * f - sy * s * 0.7);
    if (_v.lengthSq() > 1) _v.normalize();
    D.v.lerp(_v.multiplyScalar(st.droneSpeed), 1 - Math.exp(-dt * 3.5));
    const sx = D.v.x * dt, syy = D.v.y * dt, sz = D.v.z * dt, l = Math.hypot(sx, syy, sz), speed = D.v.length();
    let crash = false;
    if (l > 1e-5) {
      const h = W.raycast(D.x, D.y, D.z, sx / l, syy / l, sz / l, l + 0.35);
      if (h) { if (speed > 5 && D.age > 0.5) crash = true; else D.v.multiplyScalar(0.2); }
      else { D.x += sx; D.y += syy; D.z += sz; }
    }
    D.y = clamp(D.y, W.surfaceAt(D.x, D.z) + 0.25, 110);
    // proximity fuse
    let th = -1, near = false;
    for (const t of net.tanks.values()) if (t.alive && t.team !== net.team && Math.hypot(t.x - D.x, t.y + 1.2 - D.y, t.z - D.z) < 3.4) { th = t.id; break; }
    if (D.age > 0.5) for (const e of net.soldiers.values()) if (enemy(e, net) && Math.hypot(e.x - D.x, e.y + 1 - D.y, e.z - D.z) < 1.5) { near = true; break; }
    const here = { t: 'hd', x: r2(D.x), y: r2(D.y), z: r2(D.z), yaw: r2(D.yaw), pitch: r2(D.pitch) };
    if (input.btnPressed[0] || th >= 0 || near || crash) { D.done = true; net.send(here); net.send({ t: 'ha', a: 'boom', th: th >= 0 ? th : undefined }); }
    else if (input.pressed('KeyF') && D.age > 0.4) { D.done = true; net.send({ t: 'ha', a: 'dquit' }); }
    else { this.sendT -= dt; if (this.sendT <= 0) { this.sendT = 0.05; net.send(here); } }
    const p = pl.pos;
    H.ui.drone(true, D.t / D.time, Math.hypot(D.x - p.x, D.y - p.y, D.z - p.z), speed);
    H.snd.loop('drone', 1, 0.8 + speed / st.droneSpeed * 0.5);
  }
  camera(dt, cam, pl) {
    const D = this.drone;
    if (!D || !pl.alive) return false;
    pl.shake = damp(pl.shake, 0, 6, dt);
    const side = D.v.x * Math.cos(D.yaw) - D.v.z * Math.sin(D.yaw);
    D.roll = damp(D.roll, clamp(-side * 0.018, -0.3, 0.3) * comfort.motion, 6, dt);          // banks into a turn, as far as the comfort setting allows
    cam.position.set(D.x, D.y, D.z); cam.rotation.set(D.pitch, D.yaw, D.roll);
    cam.fov = damp(cam.fov, comfort.vfov + 6 * comfort.speedFx, 10, dt); cam.updateProjectionMatrix();
    return true;
  }

  // the wrench: nobody to hit, but something of ours to mend within reach
  melee(m, pl, cam, hit) {
    if (hit) return;
    const net = this.g.net, p = pl.pos, K = this.knife, fwx = -Math.sin(pl.yaw), fwz = -Math.cos(pl.yaw);
    for (const id of this.turrets) { const e = net.soldiers.get(id); if (e && e.hp < 0.995 && Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z) < K.range + 1.2) { m.r = ['d', id]; return; } }
    for (const t of net.tanks.values()) {
      if (!t.alive || t.team !== net.team || t.hp >= 0.995) continue;
      const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz) || 1;
      if (d < K.range + TANK.radius + 1.5 && (dx * fwx + dz * fwz) / d > 0.2) { m.r = ['t', t.id]; return; }
    }
  }

  abilities(pl) {
    const st = this.st, D = this.drone;
    return {
      turret: this.slot('turret', st.turretCd), emp: this.slot('emp', st.empCd),
      drone: D ? { active: true, time: D.t, timeMax: D.time } : this.swarmT > 0 ? { recast: true, time: this.swarmT, timeMax: 4 } : this.slot('drone', st.droneCd),
      wrench: this.meleeSlot(pl),
    };
  }
  resource() {
    const net = this.g.net;
    let e = null;
    for (const id of this.turrets) { e = net.soldiers.get(id); if (e) break; }
    return { label: e ? (this.turrets.length > 1 ? `炮台耐久 · ${this.turrets.length} 座` : '炮台耐久') : '炮台未部署', v: e ? e.hp : 0, warn: !!e && e.hp < 0.3 };
  }
}

// ================================================================== 幽影 — two suppressed pistols, cloak, blink, the marked dagger
class PhantomKit extends Kit {
  constructor(game, id, team) {
    super(game, id);
    this.view = makeView(game, id, team); this.views.push(this.view);
    this.silent = true; this.cross = true; this.left = false; this.cloakT = 0; this.cloakMax = 1; this.blinks = new Charges(); this.mark = null;
    this.viewState = { reload: -1, cloak: -1 };
  }
  spawn(pl) { super.spawn(pl); this.blinks.reset(this.st.blinkCharges); this._clear(); }
  dead() { this._clear(); }
  stow() { this._clear(); }
  _clear() { this.cloakT = 0; this.mark = null; this.viewState.cloak = -1; this.H.ui.cloak(false); }
  hc(name, v) { if (name === 'blink') this.blinks.n = Math.min(this.st.blinkCharges, this.blinks.n + 1); else super.hc(name, v); }
  onEvent(what, e) {
    if (what === 'cloak') { if (e[3]) { this.cloakT = this.cloakMax = e[4]; } else this.cloakT = 0; }
    else if (what === 'mark') this.mark = { id: e[3], x: e[4], y: e[5], z: e[6], yaw: 0, live: !!e[3], t: e[7], time: e[7] };
    else if (what === 'markgo') this.mark = null;
  }
  speedMult() { return this.cloakT > 0 ? 1 + this.st.cloakSpeed : 1; }
  viewReload() { return -1; }
  shoot(cam, pl) { this.left = !this.left; heroShot(this, pl, cam, { left: this.left, view: this.left ? LEFT : null, shake: 0.07, flash: 16 }); }

  frame(dt, pl, cam, input) {
    this.tick(dt);
    const st = this.st, g = this.g, H = this.H, net = g.net, W = g.world, p = pl.pos;
    this.blinks.tick(dt, st.blinkCharges, st.blinkCd);
    if (this.cloakT > 0) this.cloakT -= dt;
    H.ui.cloak(this.cloakT > 0, this.cloakT / this.cloakMax);
    this.viewState.reload = pl.reloadT >= 0 ? pl.reloadT / pl.reloadDur : -1;
    this.viewState.cloak = this.cloakT > 0 ? this.cloakT / this.cloakMax : -1;      // his own hands and pistols go see-through (gfx/viewcloak.js)
    if (input.pressed('KeyQ') && this.can('cloak') && this.cloakT <= 0) this.cast('cloak', st.cloakCd);
    // ---- E: blink the way he is moving (straight ahead when standing), as far as nothing solid is in the way
    if (input.pressed('KeyE') && this.silenceT <= 0 && !pl.vault) {
      const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0), s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0), sy = Math.sin(pl.yaw), cy = Math.cos(pl.yaw);
      let dx = -sy * f + cy * s, dz = -cy * f - sy * s;
      const l = Math.hypot(dx, dz);
      if (l > 0) { dx /= l; dz /= l; } else { dx = -sy; dz = -cy; }
      let x = p.x, y = p.y, z = p.z, d = 0;
      while (d < st.blinkRange - 0.01) {
        const stp = Math.min(1, st.blinkRange - d);
        if (W.raycast(x, y + 0.8, z, dx, 0, dz, stp + 0.45) || W.raycast(x, y + 1.55, z, dx, 0, dz, stp + 0.45)) break;
        x += dx * stp; z += dz * stp; d += stp;
        const gy = W.groundAt(x, z, y, 0.8);
        if (gy > y - 0.6) y = gy;                              // follows steps and slopes; over a drop he keeps his height and falls from there
      }
      if (!this.blinks.n || d < 1) H.snd.deny();
      else {
        this.blinks.take(st.blinkCd);
        const q = { x, y, z }; W.collide(q, 0.35, 1.8, 0.5);
        net.send({ t: 'ha', a: 'blink', x: r1(q.x), y: r1(q.y), z: r1(q.z) });
        const vx = pl.vel.x, vz = pl.vel.z;
        pl.place(q.x, q.y, q.z); pl.vel.set(vx, 0, vz); pl.fovKick = 7;
      }
    }
    // ---- F: throw the dagger; F again goes to it
    const M = this.mark;
    if (M) {
      M.t -= dt;
      const e = M.id ? net.soldiers.get(M.id) : null;
      if (e && e.flags & FLAG.ALIVE) { M.x = e.x; M.y = e.y; M.z = e.z; M.yaw = e.yaw; M.live = true; } else M.live = false;
      if (M.t <= 0) this.mark = null;
    }
    if (input.pressed('KeyF') && this.silenceT <= 0 && !(this.cd.markKey > 0)) {
      if (this.mark) {
        const K = this.mark;
        let x = K.x, z = K.z;
        if (K.live) { x += Math.sin(K.yaw) * 1.15; z += Math.cos(K.yaw) * 1.15; }                 // right behind him
        const q = { x, y: W.groundAt(x, z, K.y + 0.6, 0.6), z };
        if (!(q.y > K.y - 3)) q.y = K.y;
        W.collide(q, 0.35, 1.8, 0.5);
        if (Math.hypot(q.x - K.x, q.y - K.y, q.z - K.z) > 5.5) { q.x = K.x; q.y = K.y; q.z = K.z; }
        net.send({ t: 'ha', a: 'markgo', x: r1(q.x), y: r1(q.y), z: r1(q.z) });
        pl.place(q.x, q.y, q.z);
        if (K.live) { pl.yaw = K.yaw; pl.pitch = 0; }                                             // … looking at his back
        this.mark = null; this.cd.markKey = 0.5; pl.fovKick = 9;
      } else if (this.can('mark')) {
        const r = aimPoint(g, cam, st.markRange);
        if (r.soldier) this.cast('mark', st.markCd, { id: r.soldier.id });
        else this.cast('mark', st.markCd, { x: r1(r.x), y: r1(r.kind === -1 ? W.groundAt(r.x, r.z, r.y, 0) : r.y), z: r1(r.z) });
        this.cd.markKey = 0.4; H.snd.throwBlade();
      } else H.snd.deny();
    }
  }

  abilities(pl) {
    const st = this.st, M = this.mark;
    return {
      cloak: this.cloakT > 0 ? { active: true, time: this.cloakT, timeMax: this.cloakMax } : this.slot('cloak', st.cloakCd),
      blink: { charges: this.blinks.n, max: st.blinkCharges, cd: this.blinks.t, cdMax: st.blinkCd, blocked: this.silenceT > 0 },
      mark: M ? { recast: true, time: M.t, timeMax: M.time } : this.slot('mark', st.markCd), blade: this.meleeSlot(pl),
    };
  }
  resource() { const on = this.cloakT > 0; return { label: on ? '迷彩 · 隐身中' : '迷彩', v: on ? this.cloakT / this.cloakMax : 1 - (this.cd.cloak || 0) / this.st.cloakCd, hot: on }; }
}

const KITS = { vanguard: VanguardKit, falcon: FalconKit, ravager: RavagerKit, vulcan: VulcanKit, forge: ForgeKit, phantom: PhantomKit };
/** The kit of a hero, with its first-person view(s) for the given side. */
export function makeKit(game, id, team) { return new (KITS[id] || VanguardKit)(game, KITS[id] ? id : 'vanguard', team); }
