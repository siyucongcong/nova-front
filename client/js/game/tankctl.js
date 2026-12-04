// Local tank driving / gunnery (third-person chase camera with a gunner zoom).
import * as THREE from 'three';
import { TANK, WEAPONS, FLAG } from '/shared/config.js';
import { clamp, damp, wrapAngle } from '/shared/util.js';
import { traceShot, rayTank, raySphere, doorUV } from './player.js';
import { comfort } from '../comfort.js';

const DEG = Math.PI / 180;

export class TankCtl {
  constructor(game) {
    this.g = game; this.id = -1;
    this.s = { id: -1, team: 0, x: 0, y: 0, z: 0, yaw: 0, turretYaw: 0, gunPitch: 0, alive: true };
    this.speed = 0; this.aimYaw = 0; this.aimPitch = 0; this.reload = 0; this.mgCd = 0; this.sendT = 0; this.zoom = 0; this.shake = 0;
    this.shells = []; this.v1 = new THREE.Vector3(); this.v2 = new THREE.Vector3(); this.v3 = new THREE.Vector3(); this.look = new THREE.Vector3();
    this.shellGeo = new THREE.BoxGeometry(0.14, 0.14, 3); this.shellMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 3.5, 1.4), fog: false });
  }
  get active() { return this.id >= 0; }

  enter(id) {
    const t = this.g.net.tanks.get(id);
    if (!t) return;
    this.id = id;
    Object.assign(this.s, { id, team: t.team, x: t.x, y: t.y, z: t.z, yaw: t.yaw, turretYaw: t.turretYaw, gunPitch: t.gunPitch, alive: true });
    this.speed = 0; this.aimYaw = t.turretYaw; this.aimPitch = 0.02; this.reload = 0.6; this.zoom = 0; this.camY = t.y;
    this.g.view.setVisible(false);
  }
  exit(placePlayer = true) {
    if (this.id < 0) return;
    if (placePlayer) {
      const s = this.s, w = this.g.world, c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
      const p = { x: s.x + c * 3.4, y: 0, z: s.z - sn * 3.4 };
      p.y = w.surfaceAt(p.x, p.z) + 0.2; w.collide(p, 0.35, 1.8, 0.5);
      this.g.player.place(p.x, p.y, p.z); this.g.player.yaw = this.aimYaw; this.g.player.pitch = 0;
    }
    this.id = -1;
    this.g.view.setVisible(true);
    this.g.audio.loop('tank', false);
  }

  update(dt) {
    const { input, world, net, settings, audio, fx, hud, gfx } = this.g, s = this.s, cam = gfx.camera;
    const vis = this.g.tanks.tanks.get(this.id);
    // ---- aim (free-look camera; turret chases it)
    const zoomed = input.down('ShiftLeft') || input.down('ShiftRight');
    this.zoom = damp(this.zoom, zoomed ? 1 : 0, 12, dt);
    const sens = 0.0021 * settings.sens * (1 - this.zoom * 0.62);
    this.aimYaw = wrapAngle(this.aimYaw - input.dx * sens);
    this.aimPitch = clamp(this.aimPitch - input.dy * sens * (settings.invertY ? -1 : 1), -0.5, 0.6);
    s.turretYaw += clamp(wrapAngle(this.aimYaw - s.turretYaw), -TANK.turretRate * dt, TANK.turretRate * dt);
    const hullPitch = vis ? vis.pitch * Math.cos(wrapAngle(s.turretYaw - s.yaw)) : 0;
    const wantGun = clamp(this.aimPitch - hullPitch, TANK.gunMin, TANK.gunMax);
    s.gunPitch += clamp(wantGun - s.gunPitch, -0.7 * dt, 0.7 * dt);

    // ---- drive
    const emp = this.g.heroes.tankEmp(this.id);        // shut down by an EMP: the turret still turns, nothing else works
    const thr = emp ? 0 : (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0), steer = emp ? 0 : (input.down('KeyA') ? 1 : 0) - (input.down('KeyD') ? 1 : 0);
    const target = thr > 0 ? TANK.maxSpeed : thr < 0 ? -TANK.reverseSpeed : 0;
    const slopeDrag = vis ? Math.max(0, Math.sin(vis.pitch)) * 5 : 0;
    this.speed += clamp(target - this.speed, -(thr ? TANK.accel : 7) * dt, TANK.accel * dt) - slopeDrag * dt * Math.sign(this.speed || 1) * (thr > 0 ? 1 : 0);
    s.yaw = wrapAngle(s.yaw + steer * TANK.turnRate * dt * (this.speed < -0.5 ? -1 : 1) * (1 - Math.min(0.45, Math.abs(this.speed) / 26)));
    const px = s.x, pz = s.z, p = { x: s.x - Math.sin(s.yaw) * this.speed * dt, y: s.y, z: s.z - Math.cos(s.yaw) * this.speed * dt };
    world.collide(p, TANK.radius, 2.4, 0.7);
    for (const tk of net.tanks.values()) { // other tanks are obstacles too
      if (tk.id === this.id || !tk.alive) continue;
      const dx = p.x - tk.x, dz = p.z - tk.z, d = Math.hypot(dx, dz);
      if (d < 5.4 && d > 0.01) { p.x = tk.x + (dx / d) * 5.4; p.z = tk.z + (dz / d) * 5.4; }
    }
    const moved = Math.hypot(p.x - px, p.z - pz), want = Math.abs(this.speed) * dt;
    if (want > 0.001 && moved < want * 0.5) this.speed *= 0.6;
    s.x = p.x; s.z = p.z; s.y = world.surfaceAt(s.x, s.z);
    audio.loop('tank', true, Math.min(1, Math.abs(this.speed) / TANK.maxSpeed) * 0.8 + (thr ? 0.2 : 0));

    // ---- weapons
    this.reload = Math.max(0, this.reload - dt); this.mgCd -= dt;
    if (vis) {
      vis.group.updateMatrixWorld(true);
      const m = vis.muzzle(this.v1), d = vis.gunDir(this.v2);
      if (input.btnPressed[0] && this.reload <= 0 && !emp) {
        const c = WEAPONS.tankCannon;
        this.reload = c.reload; vis.recoil = 1; this.shake = 1;
        net.send({ t: 'tc', o: [+m.x.toFixed(1), +m.y.toFixed(1), +m.z.toFixed(1)], d: [d.x, d.y, d.z] });
        const mesh = new THREE.Mesh(this.shellGeo, this.shellMat); gfx.scene.add(mesh);
        this.shells.push({ mesh, x: m.x, y: m.y, z: m.z, vx: d.x * c.speed, vy: d.y * c.speed, vz: d.z * c.speed, t: 0 });
        fx.muzzle(m.x, m.y, m.z, d.x, d.y, d.z, true); audio.cannon(true);
        this.speed -= 1.2 * Math.cos(wrapAngle(s.turretYaw - s.yaw));
      }
      if (input.buttons[2] && this.mgCd <= 0 && !emp) {
        const c = WEAPONS.tankMG;
        this.mgCd = 60 / c.rpm;
        const ang = c.spread * DEG * Math.sqrt(Math.random()), phi = Math.random() * 6.2832;
        const dir = this.v3.set(Math.sin(ang) * Math.cos(phi), Math.sin(ang) * Math.sin(phi), -Math.cos(ang)).applyQuaternion(vis.gun.getWorldQuaternion(new THREE.Quaternion())).normalize();
        const ox = m.x - d.x * 3.6 + Math.cos(s.turretYaw) * 0.3, oy = m.y - d.y * 3.6, oz = m.z - d.z * 3.6 - Math.sin(s.turretYaw) * 0.3;
        const r = traceShot(this.g, ox, oy, oz, dir.x, dir.y, dir.z, c.range, this.id);
        fx.tracer(ox, oy, oz, r.x, r.y, r.z, null); fx.muzzle(ox, oy, oz, dir.x, dir.y, dir.z);
        if (r.soldier) { fx.bodyHit(r.x, r.y, r.z); hud.hitmarker(r.zone === 1, false); } else if (r.barrier >= 0) this.g.heroes.barrierHit(r.barrier, r.x, r.y, r.z); else if (r.kind >= 0) fx.impact(r.x, r.y, r.z, r.nx, r.ny, r.nz, r.kind, !r.tank);
        net.send({ t: 'f', e: [+r.x.toFixed(1), +r.y.toFixed(1), +r.z.toFixed(1)], h: r.soldier ? [r.soldier.id, r.zone] : undefined, b: r.barrier >= 0 ? r.barrier : undefined, d: r.door >= 0 ? r.door : undefined, du: r.door >= 0 ? doorUV(this.g.world.doors[r.door], r.x, r.y, r.z) : undefined, g: r.win >= 0 ? r.win : undefined, gu: r.win >= 0 ? doorUV(this.g.world.windows[r.win], r.x, r.y, r.z) : undefined, w: 1 });
        audio.shot(true, 0, 0, 0, true);
      }
    }
    if (input.pressed('KeyG')) { net.send({ t: 'exit' }); }

    // ---- network
    this.sendT -= dt;
    if (this.sendT <= 0) { this.sendT += 0.05; if (this.sendT < 0) this.sendT = 0; net.sendInput({ flags: 0, x: s.x, y: s.y, z: s.z, yaw: this.aimYaw, pitch: this.aimPitch }, s); }

    // ---- camera
    this.shake = damp(this.shake, 0, 5, dt);
    const cp = Math.cos(this.aimPitch), look = this.look.set(-Math.sin(this.aimYaw) * cp, Math.sin(this.aimPitch), -Math.cos(this.aimYaw) * cp);
    const dist = 10.5 * (1 - this.zoom) + 0.5, hgt = 3.6 * (1 - this.zoom) + 2.75 * this.zoom, t = this.g.time * 55;
    // the hull follows every dip of the 1 m terrain grid; the chase camera rides a smoothed height so the horizon does not judder at speed
    this.camY = Math.abs(s.y - (this.camY ?? s.y)) > 4 ? s.y : damp(this.camY ?? s.y, s.y, 5, dt);
    const sk = Math.min(1, this.shake) * comfort.shake;
    let cx = s.x - look.x * dist, cy = this.camY + hgt - look.y * dist * 0.6, cz = s.z - look.z * dist;
    if (this.zoom > 0.5 && vis) { vis.turret.getWorldPosition(this.v3); cx = this.v3.x + look.x * 1.3; cy = this.v3.y + 1.25; cz = this.v3.z + look.z * 1.3; }
    cy = Math.max(cy, world.surfaceAt(cx, cz) + 0.8);
    cam.position.set(cx + Math.sin(t) * sk * 0.12, cy + Math.sin(t * 1.3) * sk * 0.12, cz);
    cam.rotation.set(this.aimPitch + Math.sin(t * 1.7) * sk * 0.01, this.aimYaw, 0);
    const fov = comfort.vfov;
    cam.fov = damp(cam.fov, fov - this.zoom * (fov - 26), 14, dt); cam.updateProjectionMatrix();
    gfx.grade.uniforms.uDash.value = 0;

    // ---- HUD reticle: where the gun is actually pointing
    if (vis) {
      const m = vis.muzzle(this.v1), d = vis.gunDir(this.v2);
      const hit = world.raycast(m.x, m.y, m.z, d.x, d.y, d.z, 400), tt = hit ? hit.t : 400;
      this.v3.set(m.x + d.x * tt, m.y + d.y * tt, m.z + d.z * tt).project(cam);
      hud.tankReticle(this.v3.z < 1 ? this.v3.x : 9, this.v3.y);
    }
    hud.prompt(null);
  }

  // Own shells are simulated here; the impact point is reported to the server which applies the blast.
  updateShells(dt) {
    const { world, net, gfx } = this.g, c = WEAPONS.tankCannon;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.t += dt; sh.vy -= c.gravity * dt;
      const sp = Math.hypot(sh.vx, sh.vy, sh.vz), l = sp * dt, dx = sh.vx / sp, dy = sh.vy / sp, dz = sh.vz / sp;
      let best = l + 1, th = -1;
      const w = world.raycast(sh.x, sh.y, sh.z, dx, dy, dz, l);
      if (w) best = w.t;
      for (const tk of net.tanks.values()) {
        if (tk.id === this.id || !tk.alive) continue;
        const t = rayTank(sh.x, sh.y, sh.z, dx, dy, dz, tk);
        if (t >= 0 && t < best && t <= l) { best = t; th = tk.team !== net.team ? tk.id : -1; }
      }
      for (const e of net.soldiers.values()) {
        if (e.team === net.team || !(e.flags & FLAG.ALIVE) || e.flags & FLAG.INTANK) continue;
        const t = raySphere(sh.x, sh.y, sh.z, dx, dy, dz, e.x, e.y + 1, e.z, 0.7);
        if (t >= 0 && t < best && t <= l) best = t;
      }
      if (best <= l || sh.t > 7) {
        const k = Math.min(best, l) - 0.15;
        if (sh.t <= 7) net.send({ t: 'tf', e: [+(sh.x + dx * k).toFixed(1), +(sh.y + dy * k).toFixed(1), +(sh.z + dz * k).toFixed(1)], th });
        gfx.scene.remove(sh.mesh); this.shells.splice(i, 1);
        continue;
      }
      sh.x += dx * l; sh.y += dy * l; sh.z += dz * l;
      sh.mesh.position.set(sh.x, sh.y, sh.z); sh.mesh.lookAt(sh.x + dx, sh.y + dy, sh.z + dz);
    }
  }
}
