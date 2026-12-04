// Air raid: every few minutes a stream of jet bombers carpets a wide lane straight across the battlefield, friend and foe
// alike. The aircraft come one behind the other, a few seconds apart, each laying its own stick of bombs along the lane,
// for half a minute or more. This file holds the numbers and the lane / bomb-carpet geometry. Server (damage) and client
// (countdown, minimap, aircraft and falling bombs) both build the same carpet from the same seed, so only the seed and the
// lane travel over the wire.
import { WORLD } from './world.js';
import { mulberry32 } from './util.js';

// MOST NUMBERS BELOW ARE GUESSES. The first request only said "every so often", "a countdown" and "a fairly wide path".
// What the player asked for on 2026-12-04 is marked ASKED: a raid of at least 30 s in many waves, aircraft one after
// another a few seconds apart instead of a formation of three, and faster aircraft (they flew at 38 m/s). The exact
// values are still mine. Change freely (server and browser both read this file; raise BUILD in config.js when you do).
export const AIRSTRIKE = {
  enabled: true,
  firstDelay: [100, 160],   // GUESS  s after a battlefield opens before its first alert (random within the range)
  interval: [170, 260],     // GUESS  s from the end of one raid to the next alert
  warning: 22,              // GUESS  s of countdown between the alert and the first bomb
  halfWidth: 20,            // GUESS  half width of the marked lane (m): the red band is 40 m wide and crosses the whole map
  edgeInset: 6,             // GUESS  bombs land at least this far inside the marked edge, so the edge itself is survivable
  speed: 96,                // ASKED faster  m/s the aircraft fly along the lane (about 345 km/h)
  minDuration: 32,          // ASKED >= 30   s from the first bomb to the last: aircraft keep coming until this is covered
  sortieGap: [2.7, 3.9],    // ASKED "a few seconds apart"  s between one aircraft and the next (random within the range)
  stickSpacing: 23,         // GUESS  each aircraft drops one bomb per this many metres of lane: about 100 bombs in a raid
  stickSpread: 3.5,         // GUESS  how far a bomb may land to either side of its aircraft's track (m)
  fall: 3.4,                // GUESS  s a bomb is in the air (retarded bombs: tail brakes open, see bombRun)
  drag: 3,                  // GUESS  how hard the brakes slow it: forward speed falls to e^-drag of the aircraft's by impact
  radius: 12,               // GUESS  blast radius against infantry (m)
  damage: 420,              // GUESS  damage at the centre, falling to 0 at the radius (a Vanguard has 250 hp, an NPC 100)
  coverMult: 0.1,           // GUESS  share of the damage that still gets through a wall or a roof (underground: none at all).
                            //        Was 0.15 with the old single pass: lowered so that a raid of 85 bombs hurts someone indoors about as much as the old 53 did
  tankRadius: 8,            // GUESS  … against tanks (m)
  tankDamage: 600,          // GUESS  … at the centre (a tank has 900 hp)
  baseSafeRadius: 40,       // GUESS  no bomb lands this close to the centre of either camp (their flak keeps the bombers off)
  target: [70, 50],         // GUESS  the lane always passes through a random point within ±x, ±z of the village centre
  altitude: 82,             // GUESS  the aircraft fly this high above the village (m): low enough to be seen properly
};
/**
 * A retarded bomb's flight, the same for every bomb: its tail brakes open on release, so it loses its forward speed quickly
 * and comes down steeply, well behind the aircraft that dropped it.
 *   fall  s in the air          back  m it still travels forward after release
 *   lag   s between the aircraft passing over a point and its bomb landing there
 */
export function bombRun() {
  const A = AIRSTRIKE, f = (1 - Math.exp(-A.drag)) / A.drag;
  return { fall: A.fall, back: A.speed * A.fall * f, lag: A.fall * (1 - f) };
}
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
 * One raid. sorties = [{ t0, c, alt }]: aircraft i crosses the start of the lane t0 seconds after the first bomb, flying
 * c metres off the centre line and alt metres above or below the nominal altitude. bombs = [{ x, z, t, k }] sorted by
 * t = seconds after the first bomb, k = the sortie that dropped it. Every aircraft lays a stick along the whole lane;
 * none on the camps, none off the map. Deterministic for a given seed.
 */
export function planStrike(seed, lane, bases) {
  const A = AIRSTRIKE, rnd = mulberry32(seed), half = A.halfWidth - A.edgeInset, { HW, HD } = WORLD;
  const pass = lane.len / A.speed, { lag } = bombRun(), track = Math.max(0, half - A.stickSpread * 0.6);
  // aircraft keep coming, a few seconds apart, until the last one's last bomb lands no sooner than minDuration
  const sorties = [];
  // (the first one is over the lane before the countdown runs out: its first bomb lands as the countdown reaches zero)
  for (let t0 = -lag; ; t0 += A.sortieGap[0] + (A.sortieGap[1] - A.sortieGap[0]) * rnd()) {
    sorties.push({ t0, c: 0, alt: Math.round((rnd() * 2 - 1) * 7) });
    if (t0 + pass + lag >= A.minDuration || sorties.length >= 24) break;
  }
  // their tracks are spread evenly over the width of the lane, in a shuffled order
  const n = sorties.length, slots = sorties.map((_, i) => -track + ((i + 0.5) * track * 2) / n);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), s = slots[i]; slots[i] = slots[j]; slots[j] = s; }
  const per = Math.max(3, Math.round(lane.len / A.stickSpacing)), bombs = [];
  sorties.forEach((so, k) => {
    so.c = slots[k];
    for (let r = 0; r < per; r++) {
      const s = ((r + 0.5 + (rnd() - 0.5) * 0.7) * lane.len) / per, c = Math.max(-half, Math.min(half, so.c + (rnd() * 2 - 1) * A.stickSpread)), jt = (rnd() - 0.5) * 0.12;
      const x = lane.ax + lane.ux * s - lane.uz * c, z = lane.az + lane.uz * s + lane.ux * c;
      if (Math.abs(x) > HW - 2 || Math.abs(z) > HD - 2) continue;
      if (bases.some((b) => Math.hypot(x - b.x, z - b.z) < A.baseSafeRadius)) continue;
      bombs.push({ x, z, t: Math.max(0, so.t0 + s / A.speed + lag + jt), k });
    }
  });
  bombs.sort((a, b) => a.t - b.t);
  return { sorties, bombs, duration: sorties[n - 1].t0 + pass + lag + 0.4 };
}
