// Local first-person controller: the body every hero shares (moving, looking, climbing, the melee swing, the reload clock)
// and the Vanguard's rifle and abilities. What is special about the other heroes comes from the hero's kit (game.kit: see
// kit.js for the questions asked here, herokits.js for the answers).
import * as THREE from 'three';
import { WEAPONS, FLAG, TANK, KNIFE } from '/shared/config.js';
import { clamp, lerp, damp } from '/shared/util.js';
import { KIND } from '/shared/world.js';
import { comfort } from '../comfort.js';
import { keyLabel, boundTo } from '../settings.js';

const GRAVITY = 20, RADIUS = 0.35, STEP = 0.5;
const DEG = Math.PI / 180;

// ---- shared hit-test helpers (also used by the tank gunner)
export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const mx = ox - cx, my = oy - cy, mz = oz - cz, b = mx * dx + my * dy + mz * dz, c = mx * mx + my * my + mz * mz - r * r;
  if (c > 0 && b > 0) return -1;
  const disc = b * b - c;
  return disc < 0 ? -1 : Math.max(0, -b - Math.sqrt(disc));
}
export function rayCylY(ox, oy, oz, dx, dy, dz, cx, cz, r, y0, y1) {
  const rx = ox - cx, rz = oz - cz, a = dx * dx + dz * dz;
  if (a < 1e-9) return -1;
  const b = rx * dx + rz * dz, c = rx * rx + rz * rz - r * r, disc = b * b - a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / a;
  if (t < 0) return -1;
  const y = oy + dy * t;
  return y >= y0 && y <= y1 ? t : -1;
}
export function rayTank(ox, oy, oz, dx, dy, dz, t) {
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw), rx = ox - t.x, ry = oy - (t.y + TANK.half[1]), rz = oz - t.z;
  const lo = [rx * c - rz * s, ry, rx * s + rz * c], ld = [dx * c - dz * s, dy, dx * s + dz * c];
  let t0 = 0, t1 = 1e9;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ld[i]) < 1e-9) { if (Math.abs(lo[i]) > TANK.half[i]) return -1; continue; }
    let a = (-TANK.half[i] - lo[i]) / ld[i], b = (TANK.half[i] - lo[i]) / ld[i];
    if (a > b) { const q = a; a = b; b = q; }
    if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return -1;
  }
  return t0;
}
// Where on a door's leaf a point lies: metres along it and up it, from the centre.
export const doorUV = (d, x, y, z) => [+((x - d.x) * Math.cos(d.yaw) - (z - d.z) * Math.sin(d.yaw)).toFixed(2), +(y - d.y).toFixed(2)];
// Trace a bullet against the world, enemy soldiers and tanks. Returns { t, x,y,z, soldier, zone, tank, kind, nx,ny,nz }.
const shotRes = { t: 0, x: 0, y: 0, z: 0, soldier: null, zone: 0, tank: null, kind: 0, nx: 0, ny: 1, nz: 0, win: -1, door: -1, barrier: -1 };   // win / door: index of the window pane or house door the round went into; barrier: id of the enemy energy barrier that stopped it (kind -3)
export function traceShot(game, ox, oy, oz, dx, dy, dz, range, ownTankId = -1) {
  const { world, net } = game, R = shotRes;
  const w = world.raycast(ox, oy, oz, dx, dy, dz, range);
  R.t = w ? w.t : range; R.soldier = null; R.tank = null; R.zone = 0; R.barrier = -1;
  if (w) { R.kind = w.k; R.nx = w.nx; R.ny = w.ny; R.nz = w.nz; } else R.kind = -1;
  R.win = w && w.o && w.o.win !== undefined ? w.o.win : -1; R.door = w && w.o && w.o.door !== undefined ? w.o.door : -1;
  for (const tk of net.tanks.values()) {
    if (!tk.alive || tk.id === ownTankId) continue;
    const s = game.tankState(tk), t = rayTank(ox, oy, oz, dx, dy, dz, s);
    if (t >= 0 && t < R.t) { R.t = t; R.tank = tk; R.kind = KIND.METAL; R.nx = -dx; R.ny = 0.3; R.nz = -dz; R.soldier = null; R.win = R.door = -1; }
  }
  for (const e of net.soldiers.values()) {
    if (e.id === net.id || e.team === net.team || !(e.flags & FLAG.ALIVE) || e.flags & FLAG.INTANK) continue;
    const px = e.x - ox, pz = e.z - oz, along = px * dx + pz * dz;
    if (along < -1 || along > R.t + 1) continue;
    const cr = e.flags & FLAG.CROUCH, top = cr ? 0.98 : 1.44;
    let t = raySphere(ox, oy, oz, dx, dy, dz, e.x, e.y + (cr ? 1.14 : 1.63), e.z, 0.175), zone = 1;
    const tb = rayCylY(ox, oy, oz, dx, dy, dz, e.x, e.z, 0.3, e.y + 0.6, e.y + top + 0.06);
    if (tb >= 0 && (t < 0 || tb < t - 0.25)) { t = tb; zone = 0; }
    if (t < 0) { t = rayCylY(ox, oy, oz, dx, dy, dz, e.x, e.z, 0.24, e.y, e.y + 0.6); zone = 2; }
    if (t >= 0 && t < R.t) { R.t = t; R.soldier = e; R.zone = zone; R.tank = null; R.kind = -2; R.win = R.door = -1; }
  }
  if (range > 4 && game.heroes) game.heroes.cut(R, ox, oy, oz, dx, dy, dz);      // an enemy energy barrier stops rounds (not blades)
  R.x = ox + dx * R.t; R.y = oy + dy * R.t; R.z = oz + dz * R.t;
  return R;
}

export class Player {
  constructor(game) {
    this.g = game;
    this.pos = { x: 0, y: 0, z: 0 }; this.vel = new THREE.Vector3(); this.yaw = 0; this.pitch = 0;
    this.alive = false; this.onGround = true; this.crouch = false; this.eye = 1.68; this.sprinting = false; this.ads = false;
    this.meleeT = -1; this.meleeCd = 0; this.meleeDone = false; this.ammo = 30; this.reloadT = -1; this.reloadDur = 2.1; this.reloadStage = 0; this.fireCd = 0; this.bloom = 0; this.kickP = 0; this.kickY = 0; this.recov = 0; this.sinceShot = 9; this.sprintOut = 0;
    this.shieldUp = false; this.shieldBroken = false; this.cdDash = 0; this.cdJump = 0; this.dashT = 0; this.dashDir = new THREE.Vector3(); this.dashHit = new Set(); this.superAir = false;
    this.shake = 0; this.fovKick = 0; this.landDip = 0; this.bob = 0; this.stepAcc = 0; this.roll = 0; this.sendT = 0; this.dYaw = 0; this.dPitch = 0; this.spread = 1;
    this.vault = null; this.stepOff = 0; this.fwd = new THREE.Vector3(); this.tmp = new THREE.Vector3(); this.tmp2 = new THREE.Vector3(); this.dir = new THREE.Vector3(); this.airT = 0;
    this.slowT = 0; this.slowK = 1;          // slowed by an enemy ability: factor on the top speed for slowT seconds
  }
  get stats() { return this.g.stats; }
  get magSize() { return this.g.kit.weapon.mag + this.stats.magBonus; }

  spawn(x, y, z, yaw) {
    Object.assign(this.pos, { x, y, z }); this.vel.set(0, 0, 0); this.yaw = yaw; this.pitch = 0;
    this.vault = null;
    this.alive = true; this.onGround = true; this.crouch = false; this.ammo = this.magSize; this.reloadT = -1; this.meleeT = -1; this.dashT = 0; this.shieldUp = false; this.superAir = false; this.kickP = this.recov = 0;
    this.slowT = 0; this.fireCd = 0; this.bloom = 0; this.g.kit.spawn(this);
  }
  place(x, y, z) { Object.assign(this.pos, { x, y, z }); this.vel.set(0, 0, 0); this.onGround = false; this.vault = null; }

  // Is there something straight ahead that can be climbed: a low wall, sandbags, a fence, a crate, a window sill?
  // Returns where the move would end ({ x, y, z, top, win, window, onTop }) or null. Pure query: nothing is changed.
  _findVault() {
    const w = this.g.world, p = this.pos, fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    // 1. something solid within reach at shin height, facing us
    const h = w.raycast(p.x, p.y + 0.4, p.z, fx, 0, fz, 1.1);
    if (!h || !h.o || h.o.door !== undefined || h.nx * fx + h.nz * fz > -0.5) return null;
    const t0 = h.t;
    // 2. how high is it, and where does it end?
    let top = -1e9, end = -1;
    for (let s = t0 + 0.1; s <= t0 + 1.6; s += 0.13) {
      const g = w.groundAt(p.x + fx * s, p.z + fz * s, p.y + 1.5, 0);
      if (g > p.y + 0.42) top = Math.max(top, g);
      else if (top > -1e8) { end = s; break; }
      else if (s > t0 + 0.45) return null;                    // nothing to get a knee on: a full-height wall
    }
    const rise = top - p.y;
    if (rise < 0.45 || rise > 1.45) return null;
    const onTop = end < 0, sl = onTop ? t0 + 0.55 : end + 0.4;
    // 3. the way over it must be open at chest height (a window: only through the opening; unbroken glass gets kicked in)
    let win = -1, window = false;
    for (const off of [0, -0.2, 0.2]) {
      const ox = p.x - fz * off, oz = p.z + fx * off, r = w.raycast(ox, top + 0.42, oz, fx, 0, fz, sl + 0.1);
      if (!r) continue;
      if (r.o && r.o.win !== undefined && off === 0) win = r.o.win; else if (!(r.o && r.o.win !== undefined)) return null;
    }
    const mid = t0 + (onTop ? 0.3 : (end - t0) / 2), mx = p.x + fx * mid, mz = p.z + fz * mid, head = w.ceilingAt(mx, mz, top + 0.05) - top;
    if (head < 0.9) return null;
    if (head < 2.2 || win >= 0) window = true;
    // 4. room to land
    const lx = p.x + fx * sl, lz = p.z + fz * sl, gl = onTop ? top : w.groundAt(lx, lz, top + 0.2, 0.2);
    if (gl > top + 0.25 || gl < top - 3.2) return null;
    const q = { x: lx, z: lz, y: gl }; w.collide(q, RADIUS, 1.2, 0.3);
    if (Math.hypot(q.x - lx, q.z - lz) > 0.3 || w.ceilingAt(q.x, q.z, gl + 0.2) - gl < 1.25) return null;
    return { x: q.x, y: gl, z: q.z, top, win, window, onTop };
  }
  _startVault(c) {
    const p = this.pos, d = Math.hypot(c.x - p.x, c.z - p.z);
    this.vaultK = 0;
    this.vault = { t: 0, dur: clamp(0.3 + d * 0.11 + (c.top - p.y) * 0.1, 0.42, 0.72), x0: p.x, y0: p.y, z0: p.z, x1: c.x, y1: c.y, z1: c.z, top: c.top + (c.window ? 0.02 : 0.1), low: c.window };
    this.onGround = false; this.superAir = false; this.sprinting = false;
    if (c.win >= 0) { const g = this.g.world.windows[c.win]; this.g.smashWindow(c.win, 0, -0.1, (p.x - g.x) * g.nx + (p.z - g.z) * g.nz >= 0 ? 1 : -1, 0, true); }      // shoulder through the shutter
    this.g.audio.jump(false); this.g.view.landKick(3);
  }

  update(dt) {
    const { world, net, settings, audio, fx, view, hud } = this.g, st = this.stats, kit = this.g.kit, cfg = kit.weapon, K = kit.knife;
    const input = kit.input(this.g.input);                // (a drone pilot's body gets no input)
    const cam = this.g.gfx.camera, p = this.pos, v = this.vel;
    if (!this.alive) { this._camera(dt, cam); return; }

    // ---- look
    const baseFov = comfort.vfov, adsFov = kit.adsFov(baseFov);
    const sensScale = this.ads ? Math.tan((adsFov * DEG) / 2) / Math.tan((baseFov * DEG) / 2) : 1;
    const sens = 0.0021 * settings.sens * sensScale;
    this.dYaw = -input.dx * sens; this.dPitch = -input.dy * sens * (settings.invertY ? -1 : 1);
    this.yaw += this.dYaw; this.pitch = clamp(this.pitch + this.dPitch, -1.5, 1.5);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);

    // ---- abilities: the Vanguard's are here, every other hero's are its kit's
    const energy = net.self.shield;
    if (kit.custom) { this.shieldUp = false; kit.frame(dt, this, cam, input); }
    else {
    kit.tick(dt);
    const mute = kit.silenceT > 0;                        // an EMP has shut the suit down
    this.cdDash = Math.max(0, this.cdDash - dt); this.cdJump = Math.max(0, this.cdJump - dt);
    if (energy <= 0.5) { if (!this.shieldBroken && this.shieldUp) audio.shieldBreak(); this.shieldBroken = true; } else if (energy >= 25) this.shieldBroken = false;
    const wantShield = input.down('KeyQ') && !this.shieldBroken && this.dashT <= 0 && !mute;
    this.shieldUp = wantShield;
    audio.loop('shield', this.shieldUp);
    if (input.pressed('KeyE') && this.cdDash <= 0 && this.dashT <= 0 && !mute) {
      this.dashT = st.dashTime; this.cdDash = st.dashCd; this.dashHit.clear();
      this.dashDir.set(-sy * Math.cos(this.pitch * 0.35), Math.max(0, Math.sin(this.pitch) * 0.35), -cy * Math.cos(this.pitch * 0.35)).normalize();
      this.reloadT = -1; this.fovKick = 16; this.shieldUp = false;
      net.send({ t: 'ab', a: 'dash' }); audio.dash();
    }
    if (input.pressed('KeyF') && this.cdJump <= 0 && this.onGround && this.dashT <= 0 && !mute) {
      this.cdJump = st.superJumpCd; this.superAir = true; this.onGround = false; this.crouch = false;
      const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0), s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0), l = Math.hypot(f, s) || 1;
      v.x += ((-sy * f + cy * s) / l) * st.superJumpBoost * (f || s ? 1 : 0); v.z += ((-cy * f - sy * s) / l) * st.superJumpBoost * (f || s ? 1 : 0);
      v.y = st.superJumpVel; this.fovKick = 9; p.y += 0.05;
      net.send({ t: 'ab', a: 'jump' }); audio.jump(true); fx.dustRing(p.x, p.y, p.z, 3.2, false); this.shake = Math.max(this.shake, 0.35);
    }
    }

    // ---- movement
    const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0), s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0);
    const wantCrouch = input.down('KeyC') || (input.ctrlSafe && input.down('ControlLeft'));   // Ctrl+W closes the tab outside fullscreen
    this.crouch = wantCrouch && this.onGround && !kit.noCrouch;
    const firing = input.buttons[0] && this.reloadT < 0 && this.meleeT < 0;
    const wasSprint = this.sprinting;
    this.sprinting = (input.down('ShiftLeft') || input.down('ShiftRight')) && f > 0 && !this.crouch && !this.shieldUp && !input.buttons[2] && !firing && this.dashT <= 0 && !kit.noSprint;
    if (wasSprint && !this.sprinting) this.sprintOut = 0.14;
    this.sprintOut = Math.max(0, this.sprintOut - dt);
    this.ads = input.buttons[2] && !this.sprinting && !this.shieldUp && this.reloadT < 0 && this.dashT <= 0 && this.meleeT < 0 && !kit.noAds;
    let maxSp = this.sprinting ? st.sprintSpeed : this.crouch ? st.crouchSpeed : this.ads ? st.adsSpeed : st.walkSpeed;
    if (this.shieldUp) maxSp *= st.shieldMoveMult;
    maxSp *= kit.speedMult(this);
    if (this.slowT > 0) { this.slowT -= dt; maxSp *= this.slowK; }
    let wx = -sy * f + cy * s, wz = -cy * f - sy * s;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }

    if (this.vault && this.dashT > 0) { this.vault = null; this.vaultK = -1; }        // a dash cancels the climb
    if (this.vault) {
      // hands on the edge, body over, feet down on the far side: position follows a fixed path, nothing collides
      const vt = this.vault; vt.t += dt;
      const k = Math.min(1, vt.t / vt.dur), e = k * k * (3 - 2 * k), up = Math.min(1, k / 0.4), dn = Math.max(0, (k - 0.58) / 0.42);
      p.x = lerp(vt.x0, vt.x1, e); p.z = lerp(vt.z0, vt.z1, e);
      p.y = k < 0.58 ? lerp(vt.y0, vt.top, up * up * (3 - 2 * up)) : lerp(vt.top, vt.y1, dn * dn);
      v.set((vt.x1 - vt.x0) / vt.dur, 0, (vt.z1 - vt.z0) / vt.dur);
      this.crouch = k > 0.04 && k < 0.94; this.vaultK = k;
      if (k >= 1) { this.vault = null; this.vaultK = -1; this.onGround = true; p.y = vt.y1; v.multiplyScalar(0.55); this.landDip = 0.12; view.landKick(2.5); audio.land(false); }
    } else if (this.dashT > 0) {
      this.dashT -= dt;
      v.set(this.dashDir.x * st.dashSpeed, this.dashDir.y * st.dashSpeed, this.dashDir.z * st.dashSpeed);
      if (this.dashT <= 0) { v.multiplyScalar(0.28); }
      fx.dashTrail(p.x, p.y, p.z, net.team);
      this._dashHits();
    } else if (kit.move(dt, this, wx, wz, maxSp)) {
      // the kit has him (a rope pulling): it set the velocity
    } else if (this.onGround) {
      const accel = wl > 0 ? 60 : 45, tx = wx * maxSp, tz = wz * maxSp, ddx = tx - v.x, ddz = tz - v.z, dl = Math.hypot(ddx, ddz), stepA = accel * dt;
      if (dl <= stepA) { v.x = tx; v.z = tz; } else { v.x += (ddx / dl) * stepA; v.z += (ddz / dl) * stepA; }
      if (input.pressed('Space')) {
        const c = f >= 0 && !this.shieldUp ? this._findVault() : null;      // Space climbs what can be climbed, otherwise jumps
        if (c) this._startVault(c); else { v.y = st.jumpVel * kit.jump; this.onGround = false; this.crouch = false; audio.jump(false); }
      }
    } else {
      // air control: steer without exceeding the current horizontal speed too much
      const cur = v.x * wx + v.z * wz, add = Math.max(0, Math.min(14 * dt, Math.max(maxSp, 3) - cur));
      v.x += wx * add; v.z += wz * add;
      v.y -= GRAVITY * dt;
    }

    // ---- integrate + collide (sub-stepped so the dash cannot tunnel)
    if (!this.vault) {
    const height = this.crouch ? 1.25 : 1.8, hs = Math.hypot(v.x, v.z) * dt, steps = Math.max(1, Math.ceil(hs / 0.3));
    for (let i = 0; i < steps; i++) {
      p.x += (v.x * dt) / steps; p.z += (v.z * dt) / steps;
      if (world.collide(p, RADIUS, height, this.onGround ? STEP : 0.25) && this.dashT > 0 && i === 0) { /* glancing walls is fine */ }
    }
    for (const tk of net.tanks.values()) { // tanks are solid
      if (!tk.alive) continue;
      const tsx = this.g.tankState(tk), dx = p.x - tsx.x, dz = p.z - tsx.z, d = Math.hypot(dx, dz);
      if (d < 2.5 && p.y < tsx.y + 2.2 && d > 0.01) { p.x = tsx.x + (dx / d) * 2.5; p.z = tsx.z + (dz / d) * 2.5; }
    }
    const prevY = p.y;
    if (!this.onGround) p.y += v.y * dt;
    if (v.y > 0) { const c = world.ceilingAt(p.x, p.z, prevY + 1.0); if (p.y + height > c) { p.y = c - height; v.y = 0; } }
    const ground = world.groundAt(p.x, p.z, this.onGround ? p.y : prevY, this.onGround ? STEP : 0.12);
    if (this.onGround) {
      if (p.y - ground > 0.6) { this.onGround = false; this.airT = 0; }
      else { this.stepOff = clamp(this.stepOff + p.y - ground, -0.6, 0.6); p.y = ground; } // camera eases over steps and slopes
      v.y = 0;
    } else if (p.y <= ground && v.y <= 0) {
      const impact = -v.y;
      p.y = ground; v.y = 0; this.onGround = true;
      this.landDip = Math.min(0.28, impact * 0.016); this.g.view.landKick(impact); kit.onLand(impact, this);
      if (this.superAir) {
        this.superAir = false;
        net.send({ t: 'ab', a: 'slam' }); audio.land(true); fx.dustRing(p.x, p.y, p.z, st.slamDamage > 0 ? st.slamRadius : 3.5, st.slamDamage > 0); this.shake = Math.max(this.shake, 0.8);
      } else if (impact > 4) audio.land(false);
    } else this.airT += dt;
    }

    // ---- footsteps
    const speed = Math.hypot(v.x, v.z);
    if (this.onGround && speed > 1) { this.stepAcc += speed * dt; if (this.stepAcc > (this.sprinting ? 2.5 : 1.9)) { this.stepAcc = 0; if (!kit.step(this.sprinting)) audio.step(this.sprinting); } }

    // ---- weapon
    this.fireCd -= dt; this.sinceShot += dt;
    this.bloom = Math.max(0, this.bloom - dt * 5.5);
    // quick melee: V cuts with the knife; it interrupts a reload and blocks the trigger until the rifle is back up
    this.meleeCd -= dt;
    if (input.pressed('KeyV') && !kit.noMelee && this.meleeT < 0 && this.meleeCd <= 0 && !this.shieldUp && this.dashT <= 0 && !this.vault) {
      this.meleeT = 0; this.meleeDone = false; this.meleeCd = K.cooldown; this.reloadT = -1; audio.swing();
    }
    if (this.meleeT >= 0) {
      this.meleeT += dt;
      if (!this.meleeDone && this.meleeT >= K.hitAt) { this.meleeDone = true; this._knife(cam); }
      if (this.meleeT >= K.dur) this.meleeT = -1;
    }
    const canFire = this.reloadT < 0 && this.meleeT < 0 && !this.shieldUp && this.dashT <= 0 && !this.sprinting && this.sprintOut <= 0 && !this.vault;
    if (kit.custom) kit.gun(dt, this, cam, input, canFire);
    else if (input.buttons[0] && this.meleeT < 0) {
      if (this.ammo <= 0 && this.reloadT < 0) { if (input.btnPressed[0]) audio.dry(); this._startReload(); }
      else if (canFire) { let guard = 0; while (this.fireCd <= 0 && this.ammo > 0 && guard++ < 3) { this._fire(cam); this.fireCd += 60 / cfg.rpm; } }
    }
    if (this.fireCd < -0.05) this.fireCd = -0.05;
    if (input.pressed('KeyR') && !kit.noGun && this.ammo < this.magSize && this.reloadT < 0 && this.meleeT < 0 && !this.shieldUp) this._startReload();
    if (this.reloadT >= 0 && !kit.reload(dt, this)) {
      this.reloadT += dt;
      const k = this.reloadT / this.reloadDur;
      if (this.reloadStage === 0 && k > 0.2) { audio.reload(0); this.reloadStage = 1; }
      if (this.reloadStage === 1 && k > 0.62) { audio.reload(1); this.reloadStage = 2; }
      if (this.reloadStage === 2 && k > 0.82) { audio.reload(2); this.reloadStage = 3; }
      if (k >= 1) { this.reloadT = -1; this.ammo = this.magSize; }
    }
    // recoil: quick climb, partial recovery when the trigger is released
    if (this.kickP > 0.0001) { const d = this.kickP * Math.min(1, dt * 28); this.pitch = Math.min(1.5, this.pitch + d); this.kickP -= d; this.recov += d * 0.6; }
    if (Math.abs(this.kickY) > 0.0001) { const d = this.kickY * Math.min(1, dt * 28); this.yaw += d; this.kickY -= d; }
    if (this.sinceShot > 0.09 && this.recov > 0.0001) { const d = this.recov * Math.min(1, dt * 8); this.pitch -= d; this.recov -= d; }
    this.spread = kit.spread(this, (this.ads ? cfg.adsSpread : cfg.hipSpread * (this.crouch ? 0.75 : 1)) + (this.onGround ? Math.min(1, speed / 5) * cfg.moveSpread * (this.ads ? 0.25 : 1) : cfg.airSpread) + this.bloom * (this.ads ? 0.35 : 1), speed);

    // ---- interaction: enter a friendly tank
    let prompt = null;
    if (!kit.noTank) for (const tk of net.tanks.values()) {
      if (!tk.alive || tk.team !== net.team || tk.occupied) continue;
      if (Math.hypot(tk.x - p.x, tk.z - p.z) < TANK.enterRange) { prompt = tk; break; }
    }
    // … or say what Space would climb right now
    const climb = !prompt && this.onGround && !this.vault && input.down('KeyW') ? this._findVault() : null;
    if (prompt) hud.prompt('驾驶坦克', keyLabel(boundTo('KeyG'))); else hud.prompt(climb ? (climb.window ? '翻窗' : climb.onTop ? '攀上' : '翻越') : null, keyLabel(boundTo('Space')));
    if (prompt && input.pressed('KeyG')) net.send({ t: 'enter', id: prompt.id });

    // ---- network (20 Hz)
    this.sendT -= dt;
    if (this.sendT <= 0) { this.sendT += 0.05; if (this.sendT < 0) this.sendT = 0; this._send(); }

    this._camera(dt, cam);
    this.g.view.update(dt, { ads: this.ads, sprint: this.sprinting && speed > 3, shield: this.shieldUp, speed, onGround: this.onGround, reload: kit.viewReload(this), vault: this.vault ? this.vaultK : -1, melee: this.meleeT >= 0 ? this.meleeT / K.dur : -1, dYaw: this.dYaw, dPitch: this.dPitch, energy: st.shieldEnergy > 0 ? clamp(energy / st.shieldEnergy, 0, 1) : 0, time: this.g.time, k: kit.viewState }, cam);
  }
  _send() { const p = this.pos; this.g.net.sendInput({ flags: (this.crouch ? 1 : 0) | (this.sprinting ? 2 : 0) | (this.shieldUp ? 4 : 0) | (this.ads ? 8 : 0), x: p.x, y: p.y, z: p.z, yaw: this.yaw, pitch: this.pitch }, null); }
  /** tell the server where the player is right now (before an ability the server resolves around his position) */
  sendNow() { this.sendT = 0.05; this._send(); }

  // The moment the blade lands: sweep a short fan of rays across the cut (right to left, as the blade travels) and take the first
  // enemy in reach; failing that, whatever the middle of the cut ran into (doors and shutters take it badly).
  _knife(cam) {
    const { net, fx, audio, hud } = this.g, o = cam.position, kit = this.g.kit, K = kit.knife;
    let hit = null, wall = null;
    for (const [ay, ap] of [[0, 0], [-0.17, -0.03], [0.17, 0.02], [0, -0.2], [-0.34, -0.06], [0.34, 0.03]]) {
      this.dir.set(Math.sin(ay) * Math.cos(ap), Math.sin(ap), -Math.cos(ay) * Math.cos(ap)).applyQuaternion(cam.quaternion).normalize();
      const r = traceShot(this.g, o.x, o.y, o.z, this.dir.x, this.dir.y, this.dir.z, K.range);
      if (r.soldier) { hit = { id: r.soldier.id, zone: r.zone, x: r.x, y: r.y, z: r.z }; break; }
      if (!wall && ay === 0 && r.kind >= 0) wall = { x: r.x, y: r.y, z: r.z, nx: r.nx, ny: r.ny, nz: r.nz, kind: r.kind, tank: !!r.tank, door: r.door, win: r.win };
    }
    const m = { t: 'k' }, W = this.g.world;
    if (hit) { m.h = [hit.id, hit.zone]; fx.bodyHit(hit.x, hit.y, hit.z); hud.hitmarker(false, false); audio.stab(); this.shake = Math.max(this.shake, 0.22); }
    else if (wall) {
      fx.impact(wall.x, wall.y, wall.z, wall.nx, wall.ny, wall.nz, wall.kind, false); audio.impact(wall.x, wall.y, wall.z, wall.kind === KIND.METAL || wall.tank); this.shake = Math.max(this.shake, 0.12);
      if (wall.door >= 0) { m.d = wall.door; m.du = doorUV(W.doors[wall.door], wall.x, wall.y, wall.z); }
      if (wall.win >= 0) { m.g = wall.win; m.gu = doorUV(W.windows[wall.win], wall.x, wall.y, wall.z); }
    }
    kit.melee(m, this, cam, hit, wall);        // (the Forge's wrench mends what is his when there is nobody to hit)
    net.send(m);
  }

  _startReload() { this.reloadT = 0; this.reloadStage = 0; this.reloadDur = this.g.kit.reloadTime(this); }

  _fire(cam) {
    const { net, fx, audio, view, hud } = this.g, cfg = WEAPONS.rifle;
    this.ammo--; this.sinceShot = 0;
    // direction inside the current spread cone
    const ang = this.spread * DEG * Math.sqrt(Math.random()), phi = Math.random() * 6.2832;
    this.dir.set(Math.sin(ang) * Math.cos(phi), Math.sin(ang) * Math.sin(phi), -Math.cos(ang)).applyQuaternion(cam.quaternion).normalize();
    const o = cam.position, d = this.dir;
    const r = traceShot(this.g, o.x, o.y, o.z, d.x, d.y, d.z, cfg.range);
    const m = view.muzzleWorld(this.tmp, cam);
    const hx = r.x, hy = r.y, hz = r.z, kind = r.kind, nx = r.nx, ny = r.ny, nz = r.nz, soldier = r.soldier, tank = r.tank;
    fx.tracer(m.x, m.y, m.z, hx, hy, hz, null);
    if (soldier) { fx.bodyHit(hx, hy, hz); hud.hitmarker(r.zone === 1, false); }
    else if (r.barrier >= 0) this.g.heroes.barrierHit(r.barrier, hx, hy, hz);
    else if (kind >= 0) { fx.impact(hx, hy, hz, nx, ny, nz, kind, !tank && r.door < 0 && r.win < 0); if (tank) audio.impact(hx, hy, hz, true); }
    net.send({ t: 'f', e: [+hx.toFixed(1), +hy.toFixed(1), +hz.toFixed(1)], h: soldier ? [soldier.id, r.zone] : undefined, b: r.barrier >= 0 ? r.barrier : undefined, d: r.door >= 0 ? r.door : undefined, du: r.door >= 0 ? doorUV(this.g.world.doors[r.door], hx, hy, hz) : undefined, g: r.win >= 0 ? r.win : undefined, gu: r.win >= 0 ? doorUV(this.g.world.windows[r.win], hx, hy, hz) : undefined, w: 0 });
    audio.shot(true); view.fire();
    fx.flash(m.x, m.y, m.z, 55, 0.05);
    const rm = this.ads ? cfg.adsRecoilMult : 1, climb = Math.min(1.5, 0.75 + this.bloom * 0.35);
    this.kickP += cfg.recoilV * DEG * rm * climb; this.kickY += (Math.random() - 0.5) * 2 * cfg.recoilH * DEG * rm;
    this.bloom = Math.min(cfg.bloomMax, this.bloom + cfg.bloom);
    this.shake = Math.max(this.shake, 0.06);
  }

  _dashHits() {
    const { net, audio, hud } = this.g, p = this.pos, R = this.stats.dashRadius;
    for (const e of net.soldiers.values()) {
      if (e.id === net.id || e.team === net.team || !(e.flags & FLAG.ALIVE) || e.flags & FLAG.INTANK || this.dashHit.has(e.id)) continue;
      if (Math.hypot(e.x - p.x, e.z - p.z) < R && Math.abs(e.y - p.y) < 2.2) { this.dashHit.add(e.id); net.send({ t: 'mh', id: e.id }); audio.bash(e.x, e.y, e.z); this.shake = Math.max(this.shake, 0.5); hud.hitmarker(false, false); this.g.fx.bodyHit(e.x, e.y + 1.1, e.z); }
    }
    for (const tk of net.tanks.values()) {
      if (!tk.alive || tk.team === net.team || this.dashHit.has('T' + tk.id)) continue;
      if (Math.hypot(tk.x - p.x, tk.z - p.z) < 3.6) { this.dashHit.add('T' + tk.id); net.send({ t: 'mh', id: tk.id, tank: 1 }); audio.bash(tk.x, tk.y, tk.z); this.dashT = Math.min(this.dashT, 0.02); }
    }
  }

  addShake(a) { this.shake = Math.max(this.shake, a); }

  // The camera is the player's head: it turns only as far as the mouse turned it. Everything else that would move, tilt or
  // zoom the picture (bob, strafe roll, vault tilt, shake, FOV kicks, dash blur) is scaled by the comfort settings — see
  // client/js/comfort.js. New effects must do the same: unrequested camera motion is what makes people motion-sick.
  _camera(dt, cam) {
    const kit = this.g.kit;
    if (kit.camera(dt, cam, this)) return;                 // the kit's own camera (flying a drone)
    const p = this.pos, m = comfort.motion, fx = comfort.speedFx;
    this.eye = damp(this.eye, (this.crouch ? 1.12 : 1.68) + kit.eyeUp, 14, dt);
    this.stepOff = damp(this.stepOff, 0, 12, dt); this.landDip = damp(this.landDip, 0, 9, dt); this.shake = damp(this.shake, 0, 6, dt); this.fovKick = damp(this.fovKick, 0, 5, dt);
    const speed = Math.hypot(this.vel.x, this.vel.z), mv = this.alive && this.onGround ? Math.min(1, speed / 5) : 0;
    this.bob += dt * (this.sprinting ? 12.5 : 9) * mv;
    const bobY = (0.5 - 0.5 * Math.cos(this.bob)) * 0.035 * mv * m * (this.ads ? 0.3 : 1) * (this.sprinting ? 1.5 : 1);   // smooth at the foot-fall (no jolt)
    const strafe = this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw);
    this.roll = damp(this.roll, -strafe * 0.0045 * m, 8, dt);
    const sh = Math.min(1, this.shake) * comfort.shake, t = this.g.time * 50;
    cam.position.set(p.x + Math.sin(t * 1.3) * sh * 0.05, p.y + this.eye + this.stepOff - this.landDip * comfort.landDip + bobY + Math.sin(t * 1.7) * sh * 0.05, p.z + Math.cos(t * 1.1) * sh * 0.05);
    this.vaultCam = damp(this.vaultCam || 0, this.vault ? Math.sin(Math.min(1, this.vaultK * 1.05) * Math.PI) : 0, this.vault ? 20 : 8, dt);
    const tilt = this.vaultCam * m;
    cam.rotation.set(this.pitch - tilt * 0.24 + Math.sin(t * 2.1) * sh * 0.012, this.yaw + Math.cos(t * 1.9) * sh * 0.012, this.roll - tilt * 0.13 + Math.sin(t) * sh * 0.01);
    const base = comfort.vfov, target = (this.ads ? kit.adsFov(base) : base) + ((this.sprinting ? 4 : 0) + this.fovKick) * fx;
    cam.fov = damp(cam.fov, target, 14, dt); cam.updateProjectionMatrix();
    this.g.gfx.grade.uniforms.uDash.value = damp(this.g.gfx.grade.uniforms.uDash.value, this.dashT > 0 ? fx : 0, 12, dt);
  }
}
