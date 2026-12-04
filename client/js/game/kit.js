// A hero's kit: what the keys do for that hero. player.js runs the body (moving, looking, jumping, the reload clock) and asks
// the kit at fixed points what is special about this hero; the Vanguard's kit is this base class and changes nothing.
// The five kits that do change something are in herokits.js; what happens to everybody else on the field (other players'
// abilities, barriers, turrets, …) is HeroGame in heroes.js.
//
// What player.js asks (all optional to override):
//   input(raw)                 the input the body obeys this frame (a drone pilot's body gets none)
//   frame(dt, pl, cam, input)  once a frame, before the body moves: abilities, timers            [custom kits only]
//   adsFov(base)               field of view while aiming            speedMult(pl)   factor on the top speed
//   move(dt, pl, wx, wz, max)  true: the kit set the velocity itself (a rope pulling)
//   onLand(impact, pl)         step(sprinting) → true: the kit made the footstep sound (or none)
//   gun(dt, pl, cam, input, canFire)   the trigger                    reload(dt, pl) → true: the kit ran the reload clock
//   reloadTime(pl), viewReload(pl), spread(pl, base, speed), melee(m, pl, cam, hit, wall), camera(dt, cam, pl) → true: kit's own camera
//   spawn(pl), dead(), stow(), dispose()      life cycle
//   abilities(pl), resource(pl)               what the HUD shows
// and the flags noSprint, noAds, noTank, noMelee, noGun, noCrouch, silent, eyeUp, jump, cross, viewState.
import * as THREE from 'three';
import { WEAPONS, HEROES, FLAG, KNIFE } from '/shared/config.js';
import { HERO_MELEE } from '/shared/heroes.js';
import { traceShot, raySphere, rayCylY, doorUV } from './player.js';

export const DEG = Math.PI / 180;
const FWD = new THREE.Vector3(0, 0, -1);
const _d = new THREE.Vector3(), _c = new THREE.Vector3(), _m = new THREE.Vector3(), _q = new THREE.Quaternion();
export const r1 = (v) => +v.toFixed(1);
export const r2 = (v) => +v.toFixed(2);

/** Stored uses that come back one at a time (rockets, blinks) — the same arithmetic as spend() / refill() on the server. */
export class Charges {
  constructor() { this.n = 0; this.t = 0; }
  reset(max) { this.n = max | 0; this.t = 0; }
  tick(dt, max, cd) {
    if (this.n >= max) { this.n = max; this.t = 0; return; }
    if (this.t <= 0) this.t = cd;
    this.t -= dt;
    if (this.t <= 0) { this.n++; this.t = this.n < max ? cd : 0; }
  }
  take(cd) { if (this.n <= 0) return false; this.n--; if (this.t <= 0) this.t = cd; return true; }
}

/** Where a ray meets one soldier: { t, zone } (zone 1 head, 0 body, 2 legs) or null. Same test as traceShot in player.js. */
const hitOut = { t: 0, zone: 0 };
export function soldierHit(e, ox, oy, oz, dx, dy, dz) {
  const cr = e.flags & FLAG.CROUCH, top = cr ? 0.98 : 1.44;
  let t = raySphere(ox, oy, oz, dx, dy, dz, e.x, e.y + (cr ? 1.14 : 1.63), e.z, 0.175), zone = 1;
  const tb = rayCylY(ox, oy, oz, dx, dy, dz, e.x, e.z, 0.3, e.y + 0.6, e.y + top + 0.06);
  if (tb >= 0 && (t < 0 || tb < t - 0.25)) { t = tb; zone = 0; }
  if (t < 0) { t = rayCylY(ox, oy, oz, dx, dy, dz, e.x, e.z, 0.24, e.y, e.y + 0.6); zone = 2; }
  if (t < 0) return null;
  hitOut.t = t; hitOut.zone = zone;
  return hitOut;
}

export class Kit {
  constructor(game, id) {
    this.g = game; this.id = id; this.hero = HEROES[id]; this.wname = this.hero.weapon; this.weapon = WEAPONS[this.wname];
    this.custom = id !== 'vanguard'; this.knife = HERO_MELEE[id] || KNIFE;
    this.noSprint = this.noAds = this.noTank = this.noMelee = this.noGun = this.noCrouch = false;
    this.silent = false; this.eyeUp = 0; this.jump = 1; this.cross = false;      // cross: the crosshair stays up while aiming
    this.cd = {}; this.silenceT = 0; this.viewState = {}; this.view = null; this.views = [];
  }
  get st() { return this.g.stats; }
  get H() { return this.g.heroes; }

  // ---- life cycle
  spawn(pl) { this.cd = {}; this.silenceT = 0; }
  dead() {}
  stow() {}
  dispose() { this.stow(); for (const v of this.views) v.dispose(); this.views.length = 0; }

  // ---- cooldowns (the server keeps the same clocks, with half a second of slack)
  tick(dt) { const c = this.cd; for (const k in c) if (c[k] > 0) c[k] = Math.max(0, c[k] - dt); if (this.silenceT > 0) this.silenceT -= dt; }
  can(name) { return !(this.cd[name] > 0) && this.silenceT <= 0; }
  cast(name, secs, msg) { this.cd[name] = Math.max(0.5, secs); this.g.net.send({ t: 'ha', a: name, ...msg }); }
  /** an ability slot on a plain cooldown */
  slot(name, cdMax, more) { const s = { cd: this.cd[name] || 0, cdMax, blocked: this.silenceT > 0 }; return more ? Object.assign(s, more) : s; }
  meleeSlot(pl) { return { cd: Math.max(0, pl.meleeCd) / this.knife.cooldown, cdMax: 1, active: pl.meleeT >= 0, hidden: this.noMelee }; }

  // ---- what player.js asks
  input(raw) { return raw; }
  frame(dt, pl, cam, input) { this.tick(dt); }
  adsFov(base) { return base * 0.62; }
  speedMult(pl) { return 1; }
  move(dt, pl, wx, wz, maxSp) { return false; }
  onLand(impact, pl) {}
  step(sprinting) { return this.silent; }
  interval(pl) { return 60 / this.weapon.rpm; }
  reloadTime(pl) { return this.weapon.reload * this.st.reloadMult; }
  reload(dt, pl) { return false; }
  viewReload(pl) { return pl.reloadT >= 0 ? pl.reloadT / pl.reloadDur : -1; }
  spread(pl, base, speed) { return base; }
  melee(m, pl, cam, hit, wall) {}
  camera(dt, cam, pl) { return false; }
  abilities(pl) { return null; }
  resource(pl) { return null; }
  onEvent(what, e) {}                  // an ability event of the local player's own (['ha', me, what, …])
  hc(name, v) { if (v < 0 && this.cd[name] > 0) this.cd[name] = Math.max(0, this.cd[name] + v); }      // ['hc', ability, seconds off the cooldown]
  hr(v) {}                             // ['hr', rage]

  /** The trigger of an ordinary gun: fires as long as it is held, at the weapon's rate; an empty magazine reloads. */
  gun(dt, pl, cam, input, canFire) {
    if (this.noGun || !input.buttons[0] || pl.meleeT >= 0) return;
    if (pl.ammo <= 0 && pl.reloadT < 0) { if (input.btnPressed[0]) this.g.audio.dry(); pl._startReload(); }
    else if (canFire) { let guard = 0; while (pl.fireCd <= 0 && pl.ammo > 0 && guard++ < 4) { this.shoot(cam, pl); pl.fireCd += this.interval(pl); } }
  }
  shoot(cam, pl) { heroShot(this, pl, cam); }
}

/**
 * One trigger pull of a hero weapon: the rounds are traced here (hits are the shooter's to detect, like the rifle's), drawn,
 * and reported in one 'hf' message. o: spread (degrees, default the player's), ax / ay (aim offset in radians: scope sway),
 * left (the left-hand gun), view (passed to the view's fire()), shake, flash, free (no round leaves the magazine).
 */
export function heroShot(kit, pl, cam, o = {}) {
  const g = kit.g, { net, fx, audio, hud, world } = g, cfg = kit.weapon, view = g.view, H = g.heroes;
  if (!o.free) pl.ammo--;
  pl.sinceShot = 0;
  const O = cam.position, n = cfg.pellets || 1;
  // the middle of the pattern: somewhere inside the current spread cone
  const ang = (o.spread ?? pl.spread) * DEG * Math.sqrt(Math.random()), phi = Math.random() * 6.2832;
  _c.set(Math.sin(ang) * Math.cos(phi) + (o.ax || 0), Math.sin(ang) * Math.sin(phi) + (o.ay || 0), -Math.cos(ang)).normalize().applyQuaternion(cam.quaternion);
  if (n > 1) _q.setFromUnitVectors(FWD, _c);
  const m = view.muzzleWorld(_m, cam, o.left), mx = m.x, my = m.y, mz = m.z;
  const hits = [], msg = { t: 'hf' };
  let head = false, flesh = 0;
  for (let i = 0; i < n; i++) {
    const d = _d.copy(_c);
    if (n > 1) { const a = cfg.cone * DEG * Math.sqrt((i + Math.random()) / n), p = Math.random() * 6.2832; d.set(Math.sin(a) * Math.cos(p), Math.sin(a) * Math.sin(p), -Math.cos(a)).applyQuaternion(_q); }
    const r = traceShot(g, O.x, O.y, O.z, d.x, d.y, d.z, cfg.range);
    if (i === 0) msg.e = [r1(r.x), r1(r.y), r1(r.z)];
    fx.tracer(mx, my, mz, r.x, r.y, r.z, null);
    if (r.soldier) {
      const h = hits.find((k) => k[0] === r.soldier.id && k[1] === r.zone);
      if (h) h[2]++; else hits.push([r.soldier.id, r.zone, 1]);
      if (flesh++ < 3) fx.bodyHit(r.x, r.y, r.z);
      if (r.zone === 1) head = true;
    } else if (r.barrier >= 0) { H.barrierHit(r.barrier, r.x, r.y, r.z); msg.b = r.barrier; }
    else if (r.kind >= 0) {
      fx.impact(r.x, r.y, r.z, r.nx, r.ny, r.nz, r.kind, !r.tank && r.door < 0 && r.win < 0);
      if (r.tank && i === 0) audio.impact(r.x, r.y, r.z, true);
      if (r.door >= 0 && msg.d === undefined) { msg.d = r.door; msg.du = doorUV(world.doors[r.door], r.x, r.y, r.z); }
      if (r.win >= 0 && msg.g === undefined) { msg.g = r.win; msg.gu = doorUV(world.windows[r.win], r.x, r.y, r.z); }
    }
  }
  if (hits.length) { msg.h = hits; hud.hitmarker(head, false); }
  net.send(msg);
  H.snd.shot(kit.wname, true);
  view.fire(o.view); fx.flash(mx, my, mz, o.flash ?? 55, 0.05);
  const rm = pl.ads ? cfg.adsRecoilMult : 1, climb = Math.min(1.5, 0.75 + pl.bloom * 0.35);
  pl.kickP += cfg.recoilV * DEG * rm * climb; pl.kickY += (Math.random() - 0.5) * 2 * cfg.recoilH * DEG * rm;
  pl.bloom = Math.min(cfg.bloomMax, pl.bloom + cfg.bloom);
  pl.shake = Math.max(pl.shake, o.shake ?? 0.06);
  return hits.length;
}

/** The point under the crosshair within `range` (world, tanks, enemies): the shared result of traceShot. */
export function aimPoint(g, cam, range) {
  _d.set(0, 0, -1).applyQuaternion(cam.quaternion);
  const O = cam.position;
  return traceShot(g, O.x, O.y, O.z, _d.x, _d.y, _d.z, range);
}
