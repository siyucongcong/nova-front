// Air raid: every few minutes bombers carpet a wide lane straight across the battlefield, friend and foe alike.
// This file holds the numbers and the lane / bomb-carpet geometry. Server (damage) and client (countdown, minimap, bombers
// and falling bombs) both build the same carpet from the same seed, so only the seed and the lane travel over the wire.
import { WORLD } from './world.js';
import { mulberry32 } from './util.js';

// EVERY NUMBER BELOW IS A FIRST GUESS. The request only said "every so often", "a countdown" and "a fairly wide path";
// nothing here was specified or play-tested against real players. Change freely (server and browser both read this file).
export const AIRSTRIKE = {
  enabled: true,
  firstDelay: [100, 160],   // GUESS  s after a battlefield opens before its first alert (random within the range)
  interval: [170, 260],     // GUESS  s from the end of one raid to the next alert
  warning: 22,              // GUESS  s of countdown between the alert and the first bomb
  halfWidth: 20,            // GUESS  half width of the marked lane (m): the red band is 40 m wide and crosses the whole map
  edgeInset: 6,             // GUESS  bombs land at least this far inside the marked edge, so the edge itself is survivable
  speed: 38,                // GUESS  m/s the bombers, and the line of impacts under them, advance along the lane
  bombSpacing: 10.5,        // GUESS  one bomb per (spacing x spacing) m2 of lane: about 80 bombs on a 300 m lane
  radius: 12,               // GUESS  blast radius against infantry (m)
  damage: 420,              // GUESS  damage at the centre, falling to 0 at the radius (a Vanguard has 250 hp, an NPC 100)
  coverMult: 0.15,          // GUESS  share of the damage that still gets through a wall or a roof (underground: none at all)
  tankRadius: 8,            // GUESS  … against tanks (m)
  tankDamage: 600,          // GUESS  … at the centre (a tank has 900 hp)
  baseSafeRadius: 40,       // GUESS  no bomb lands this close to the centre of either camp (their flak keeps the bombers off)
  target: [70, 50],         // GUESS  the lane always passes through a random point within ±x, ±z of the village centre
  altitude: 110,            // bombers fly this high above the village (m); with gravity it sets how long a bomb is in the air
};
export const BOMB_GRAVITY = 9.8;
/** the tag an air-raid kill carries in the kill feed (shown as is: the HUD has no label table entry for it) */
export const AIR_WEAPON = '空袭';

/** lane flown from A to B: unit direction (ux, uz); the across axis is (-uz, ux) */
export function makeLane(ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
  return { ax, az, bx, bz, len, ux: dx / len, uz: dz / len };
}

/** a straight lane through a random point of the village at a random heading, cut off at the map edge */
export function pickLane(rnd = Math.random) {
  const { HW, HD } = WORLD, A = AIRSTRIKE;
  const px = (rnd() * 2 - 1) * A.target[0], pz = (rnd() * 2 - 1) * A.target[1], th = rnd() * Math.PI, ux = Math.cos(th), uz = Math.sin(th);
  let t0 = -1e9, t1 = 1e9;
  if (Math.abs(ux) > 1e-6) { const a = (-HW - px) / ux, b = (HW - px) / ux; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
  if (Math.abs(uz) > 1e-6) { const a = (-HD - pz) / uz, b = (HD - pz) / uz; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
  const p = [px + ux * t0, pz + uz * t0, px + ux * t1, pz + uz * t1];
  return rnd() < 0.5 ? makeLane(p[0], p[1], p[2], p[3]) : makeLane(p[2], p[3], p[0], p[1]);
}

/** where a point sits relative to the lane: s = metres along it from A, c = signed metres off its centre line */
export function laneCoords(lane, x, z) {
  const rx = x - lane.ax, rz = z - lane.az;
  return { s: rx * lane.ux + rz * lane.uz, c: rz * lane.ux - rx * lane.uz };
}

/** how far blast reaches beyond the marked edge of the lane (and inside the marked edge of a camp's safe circle) */
export const blastSpill = () => AIRSTRIKE.radius - AIRSTRIKE.edgeInset;

/**
 * How exposed a point is to a raid on this lane: 2 = inside the marked band, 1 = outside it but within reach of blast,
 * 0 = clear. `out` (optional) receives c (signed offset from the centre line) and clear (metres to walk sideways, away
 * from the centre line, to be out of reach entirely).
 */
export function laneThreat(lane, bases, x, z, out = null) {
  const A = AIRSTRIKE, { c } = laneCoords(lane, x, z), off = Math.abs(c), reach = A.halfWidth + blastSpill();
  if (out) { out.c = c; out.clear = Math.max(0, reach - off); }
  let level = off < A.halfWidth ? 2 : off < reach ? 1 : 0;
  for (const b of bases) {
    const d = Math.hypot(x - b.x, z - b.z);
    if (d < A.baseSafeRadius - A.radius) level = 0;                              // deep inside a camp: nothing reaches
    else if (d < A.baseSafeRadius - A.edgeInset) level = Math.min(level, 1);    // inside the camp's marked circle
  }
  if (out && !level) out.clear = 0;
  return level;
}

/**
 * The bomb carpet for one raid: [{ x, z, t }] sorted by t = seconds after the first bomb. Rows across the lane, a few
 * bombs to a row, every one jittered; none on the camps, none off the map. Deterministic for a given seed.
 */
export function planStrike(seed, lane, bases) {
  const A = AIRSTRIKE, rnd = mulberry32(seed), half = A.halfWidth - A.edgeInset, { HW, HD } = WORLD;
  const rows = Math.max(1, Math.round(lane.len / A.bombSpacing)), cols = Math.max(1, Math.round((half * 2) / A.bombSpacing));
  const bombs = [];
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    const s = ((r + 0.5 + (rnd() - 0.5) * 0.8) * lane.len) / rows, c = -half + ((k + 0.5 + (rnd() - 0.5) * 0.8) * half * 2) / cols, jt = (rnd() - 0.5) * 0.5;
    const x = lane.ax + lane.ux * s - lane.uz * c, z = lane.az + lane.uz * s + lane.ux * c;
    if (Math.abs(x) > HW - 2 || Math.abs(z) > HD - 2) continue;
    if (bases.some((b) => Math.hypot(x - b.x, z - b.z) < A.baseSafeRadius)) continue;
    bombs.push({ x, z, t: Math.max(0, s / A.speed + jt) });
  }
  bombs.sort((a, b) => a.t - b.t);
  return { bombs, duration: lane.len / A.speed + 0.4 };
}
