// A driven tank runs soldiers over: enemy infantry (players, NPCs, turrets) under a moving hull are hurt by how fast it is coming at
// them, NPCs of either side are shoved out of its way. Numbers: CRUSH in shared/config.js. The kill is the driver's, weapon 'crush'.
//
// The tank's position is the driver's client's word (Room.onBinary), about 20 reports a second with network jitter, so the speed is
// measured here over the last CRUSH.window seconds of reports, stamped with the time they arrived.
import { TANK, CRUSH } from '../shared/config.js';
import { clamp, wrapAngle } from '../shared/util.js';

const clock = () => performance.now() / 1000;

/** Room.onBinary: the driver's client has just said where its tank is. */
export function crushSample(t) {
  const h = t.trail || (t.trail = []), now = clock();
  h.push(now, t.x, t.z, t.yaw);
  while (h.length > 8 && now - h[4] > CRUSH.window) h.splice(0, 4);
}

/** Somebody climbed in: forget how the tank moved before. */
export function crushReset(t) { if (t.trail) t.trail.length = 0; }

/** Velocity (m/s) and yaw rate (rad/s) of the hull, or null while it stands. */
export function hullMotion(t) {
  const h = t.trail, n = h ? h.length : 0;
  if (n < 8 || clock() - h[n - 4] > 0.3) return null;                 // no fresh reports: it is not moving
  const dt = h[n - 4] - h[0];
  if (dt < 0.07) return null;
  let vx = (h[n - 3] - h[1]) / dt, vz = (h[n - 2] - h[2]) / dt;
  const sp = Math.hypot(vx, vz), cap = TANK.maxSpeed * 1.25;
  if (sp > cap) { vx *= cap / sp; vz *= cap / sp; }
  const w = clamp(wrapAngle(h[n - 1] - h[3]) / dt, -TANK.turnRate * 1.5, TANK.turnRate * 1.5);
  return sp < 0.3 && Math.abs(w) < 0.15 ? null : { vx, vz, w };
}

/** What a hull closing at `v` m/s does to a soldier. */
export function crushDamage(v) {
  if (v < CRUSH.minSpeed) return 0;
  if (v >= CRUSH.lethalSpeed) return CRUSH.lethalDamage;
  return CRUSH.minDamage + (CRUSH.maxDamage - CRUSH.minDamage) * Math.pow((v - CRUSH.minSpeed) / (CRUSH.lethalSpeed - CRUSH.minSpeed), CRUSH.curve);
}

/** Room.tick, for every tank with a driver. */
export function tankCrush(room, t, dt) {
  const drv = room.soldiers.get(t.driver);
  if (!drv || !drv.alive) return;
  const m = hullMotion(t);
  if (!m) return;
  const now = room.time, hw = TANK.half[0] + CRUSH.body, hl = TANK.half[2] + CRUSH.body;
  const fx = -Math.sin(t.yaw), fz = -Math.cos(t.yaw), rx = Math.cos(t.yaw), rz = -Math.sin(t.yaw);     // the hull's forward and right
  for (const s of room.list) {
    if (!s.alive || s.inTank >= 0 || s === drv || s.y > t.y + CRUSH.top || s.y < t.y - CRUSH.below) continue;
    const dx = s.x - t.x, dz = s.z - t.z;
    if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
    const lx = dx * rx + dz * rz, lz = dx * fx + dz * fz, ox = hw - Math.abs(lx), oz = hl - Math.abs(lz);
    if (ox <= 0 || oz <= 0) continue;                                 // not under the hull
    // how fast the hull moves where the soldier stands (a turning tank sweeps its ends sideways), and how squarely at him
    const px = m.vx + m.w * (lx * fx - lz * rx), pz = m.vz + m.w * (lx * fz - lz * rz), sp = Math.hypot(px, pz), d = Math.hypot(dx, dz);
    const toward = sp > 0.01 && d > 0.01 ? (px * dx + pz * dz) / (sp * d) : 0;
    const v = sp * clamp((toward - 0.15) / 0.6, 0, 1);                // full in the hull's path, nothing for one it merely brushes past or leaves behind
    if (s.team !== t.team && v >= CRUSH.minSpeed && (v >= CRUSH.lethalSpeed || now - (s.crushT ?? -9) >= CRUSH.interval)) {
      s.crushT = now;
      room.damageSoldier(s, crushDamage(v), drv, 'crush', false);
      if (!s.alive) continue;
    }
    // NPCs do not see tanks as obstacles: the hull shoves them out — through its nearest face, and off to the side from under the bow
    if (s.isPlayer || s.dev || !s.ai || s.ai.vault || toward <= 0) continue;
    if (oz < ox) {
      const k = Math.sign(lz) * oz, side = (lx > 0.05 ? 1 : lx < -0.05 ? -1 : s.id & 1 ? 1 : -1) * Math.min(ox, Math.max(2.5, sp) * dt);
      s.x += fx * k + rx * side; s.z += fz * k + rz * side;
    } else { const k = Math.sign(lx || 1) * ox; s.x += rx * k; s.z += rz * k; }
    room.world.collide(s, 0.4, 1.7, 0.55);
  }
}
