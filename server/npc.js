// Server-side AI for the assault infantry that keeps the battlefield alive.
//
// Movement runs on the navigation grid (nav.js): NPCs advance along their lane through the village, and on the way some of
// them break off to take a window in a house, climb the bell tower, hold the inn balcony or go under the square through the
// tunnel. They vault low walls and window sills, shoot shut doors open, chase a lost target into buildings and fight from cover.
// Held up by someone at middle range, one in three of them breaks off and goes round by the side lanes to come out beside him.
// They only notice what is in front of them (a wide cone, plus whatever is very close or shooting nearby), and a soldier shot
// from behind flinches and turns before he can answer.
import { NPC, WINDOW_HP } from '../shared/config.js';
import { clamp, wrapAngle, lerp } from '../shared/util.js';
import { getNav, EDGE } from './nav.js';
import { heroUnseen } from './heroes.js';

const EYE = 1.55, EYE_C = 1.0;
const PEACE = !!process.env.NF_PEACE;
const DBG = !!process.env.NF_NAVDBG;   // dev only: NPCs walk their routes without fighting (screenshots, route checks)
const r1 = (v) => Math.round(v * 10) / 10;
const YV = 1.2;                         // village shelf level (shared/world.js)

// perception: a wide cone ahead, a narrower view out to the sides, all round only very close; gunfire is heard
const FRONT_R = 85, FRONT_COS = Math.cos((70 * Math.PI) / 180);
const SIDE_R = 30, SIDE_COS = Math.cos((105 * Math.PI) / 180);
const NEAR_R = 8, HEAR_R = 45;
const ENGAGE_R = 48;                    // beyond this an NPC keeps advancing (walking, firing when it can) instead of digging in
const TURN_COMBAT = 4.0, TURN_MOVE = 8; // rad/s
const AIM_TOL = 0.16;                   // must face the target this closely before shooting

/** Running totals (logged by the room when NF_NAVLOG=1). */
export const npcStats = { paths: 0, pathFail: 0, searchMs: 0, stuck: 0, vaults: 0, drops: 0, doors: 0, windows: 0, poi: 0, tower: 0, tunnel: 0, cover: 0, flanked: 0, search: 0 };

const wpOf = (room, n, p) => {
  const lane = room.world.lanes[n.ai.lane];
  return lane[n.team === 0 ? p : lane.length - 1 - p];
};
const alive = (room, e) => e && e.alive && e.inTank < 0 && room.soldiers.get(e.id) === e;
const yawTo = (n, x, z) => Math.atan2(-(x - n.x), -(z - n.z));
const turn = (n, yaw, rate, dt) => { const d = wrapAngle(yaw - n.yaw); n.yaw += clamp(d, -rate * dt, rate * dt); return Math.abs(d); };

// ------------------------------------------------------------------ navigation helpers
function navOf(room) {
  if (!room.nav) {
    room.nav = getNav(room.world);
    room.nav.pois ||= buildPois(room.world, room.nav);
    room.poiClaim = new Map();
  }
  if (room.navTick !== room.time) { room.navTick = room.time; room.navBudget = 3; room.coverBudget = 2; }
  return room.nav;
}

// Places worth holding: behind every house window, the belfry, the inn balcony and upper floor, the church windows —
// plus both ends of the tunnel, which NPCs use to cross under the square.
function buildPois(w, nav) {
  const b0 = w.bases[0].npcSpawns[0], main = nav.comp[nav.nearest(b0.x, b0.z, w.groundAt(b0.x, b0.z, YV + 1, 0.6))];
  const pois = [];
  const add = (kind, x, z, y, fx, fz) => {
    const i = nav.nearest(x, z, y, 1.0);
    if (i < 0 || nav.comp[i] !== main || Math.abs(nav.nodeY[i] - y) > 0.8) return;
    if (pois.some((p) => p.node === i)) return;
    pois.push({ i: pois.length, kind, node: i, x: nav.nodeX(i), y: nav.nodeY[i], z: nav.nodeZ(i), yaw: Math.atan2(-fx, -fz) });
  };
  const linked = new Set(); for (const k of nav.edges.eWin) if (k >= 0) linked.add(k);
  for (const g of w.windows) if (linked.has(g.i)) add('window', g.x - g.nx * 0.85, g.z - g.nz * 0.85, w.groundAt(g.x - g.nx * 0.85, g.z - g.nz * 0.85, g.y - g.h / 2 + 0.2, 0.3), g.nx, g.nz);
  // the Bund's lilong: the crossings, yards and blind alleys from which a lane can be watched (world.posts, shared/lilong.js)
  for (const p of w.posts || []) add('corner', p.x, p.z, w.groundAt(p.x, p.z, YV + 1, 0.6), p.fx, p.fz);
  if (w.map && w.map !== 'village') return pois;      // the hand-placed spots below belong to the village
  // bell tower: the belfry floor, looking out of three of the arches
  const TX = -9.2, TZ = -29.5, TY = YV + 12.1;
  add('tower', TX - 1.6, TZ, TY, -1, 0); add('tower', TX - 0.4, TZ - 1.7, TY, 0, -1); add('tower', TX - 0.4, TZ + 1.7, TY, 0, 1);
  // inn: balcony over the square, upper-floor windows
  add('balcony', -12.2, 17.7, YV + 3.1, 0, -1); add('balcony', -9.4, 17.7, YV + 3.1, 0, -1);
  for (const x of [-14.6, -10.8]) add('upper', x, 26.6, YV + 3.1, 0, 1);
  add('upper', -16.2, 21, YV + 3.1, -1, 0); add('upper', -16.2, 25, YV + 3.1, -1, 0);
  // church nave windows (open, no shutters)
  for (const x of [-30, -25.5, -16.5]) { add('church', x, -33.6, YV + 0.1, 0, -1); add('church', x, -25.4, YV + 0.1, 0, 1); }
  // tunnel ends: the crypt and the inn cellar
  add('tunnel', -13.6, -30.2, YV - 3, 0, 1); add('tunnel', -10.4, 23.6, YV - 3, 0, -1);
  return pois;
}

function plan(room, n, x, y, z, maxExpand = 30000) {
  const nav = room.nav, ai = n.ai;
  if (room.navBudget <= 0) return 'busy';
  const s = nav.nearest(n.x, n.z, n.y), t = nav.nearest(x, z, y, 3);
  if (s < 0 || t < 0) { npcStats.pathFail++; if (DBG) console.log('nav: no node', s < 0 ? 'start' : 'goal', r1(n.x), r1(n.y), r1(n.z), '->', r1(x), r1(y), r1(z), ai.mode); return null; }
  if (s === t) return [{ x: nav.nodeX(t), y: nav.nodeY[t], z: nav.nodeZ(t), type: EDGE.WALK, win: -1, door: -1 }];
  if (Math.hypot(x - n.x, z - n.z) < 30 && nav.straight(s, t)) return [{ x: nav.nodeX(t), y: nav.nodeY[t], z: nav.nodeZ(t), type: EDGE.WALK, win: -1, door: -1 }];
  room.navBudget--;
  const doors = room.world.doors, t0 = performance.now();
  const path = nav.search(s, t, { maxExpand, doorCost: (d) => (doors[d].broken ? 0 : 3) });
  const ms = performance.now() - t0; npcStats.searchMs += ms; npcStats.paths++; npcStats.maxSearch = Math.max(npcStats.maxSearch || 0, ms);
  if (DBG && ms > 8) console.log('nav: slow search', ms.toFixed(1), 'ms', ai.mode, r1(n.x), r1(n.z), '->', r1(x), r1(z), path ? path.length : 'fail');
  if (!path) { npcStats.pathFail++; ai.failT = room.time; if (DBG) console.log('nav: no path', r1(n.x), r1(n.y), r1(n.z), '->', r1(x), r1(y), r1(z), ai.mode, 'comp', nav.comp[s], nav.comp[t]); return null; }
  return nav.toWaypoints(path);
}

// Walk the current path. Returns [mx, mz] (unit move direction), or null when the NPC is busy with a door or has arrived.
function followPath(room, n, dt) {
  const ai = n.ai, p = ai.path, w = room.world, now = room.time;
  if (!p || p.i >= p.wps.length) return null;
  const q = p.wps[p.i];
  // vault / drop: the link starts where we stand now
  if (q.type !== EDGE.WALK) { startVault(room, n, q); p.i++; return null; }
  // a shut door in the way: shoot it open
  const dIdx = q.door >= 0 ? q.door : p.i + 1 < p.wps.length && p.wps[p.i + 1].door >= 0 ? p.wps[p.i + 1].door : -1;
  if (dIdx >= 0) {
    const d = w.doors[dIdx];
    if (!d.broken && Math.hypot(d.x - n.x, d.z - n.z) < 2.3) { breachDoor(room, n, d, dt); ai.prog = now; return null; }
  }
  const dx = q.x - n.x, dz = q.z - n.z, dist = Math.hypot(dx, dz);
  const last = p.i === p.wps.length - 1, next = p.wps[p.i + 1];
  const tol = last || (next && next.type !== EDGE.WALK) || (next && Math.abs(next.y - q.y) > 0.4) ? 0.35 : q.door >= 0 ? 0.6 : 0.8;
  if (dist < tol && Math.abs(q.y - n.y) < 1.2) {
    // Cutting the corner is fine in the open. Between walls the next leg must be clear from where he stands — or he
    // turns too soon and runs into the corner of the house (the lilong is all corners).
    let cut = true;
    if (dist > 0.35 && next && next.type === EDGE.WALK) { const nav = room.nav, a = nav.nearest(n.x, n.z, n.y, 0.8), b = nav.nearest(next.x, next.z, next.y, 0.8); cut = a >= 0 && b >= 0 && nav.straight(a, b); }
    if (cut) { p.i++; ai.prog = now; return followPath(room, n, dt); }
  }
  return [dx / dist, dz / dist];
}

function startVault(room, n, q) {
  const ai = n.ai, d = Math.hypot(q.x - n.x, q.z - n.z), vault = q.type === EDGE.VAULT;
  const top = vault ? room.world.groundAt((n.x + q.x) / 2, (n.z + q.z) / 2, n.y + 1.5, 0) : Math.max(n.y, q.y);
  ai.vault = { t: 0, dur: clamp(d / 5, 0.25, 0.7) + (vault ? 0 : Math.max(0, n.y - q.y) * 0.06), x0: n.x, y0: n.y, z0: n.z, x1: q.x, y1: q.y, z1: q.z, peak: Math.max(top + 0.12, n.y, q.y), crouch: vault };
  n.yaw = yawTo(n, q.x, q.z);
  if (vault) npcStats.vaults++; else npcStats.drops++;
  if (q.win >= 0 && !room.world.windows[q.win].broken) { room.hitWindow(q.win, WINDOW_HP, 0, -0.1, n.x, n.z); npcStats.windows++; }   // shoulder through the shutter
}
function stepVault(room, n, dt) {
  const v = n.ai.vault;
  v.t += dt;
  const k = Math.min(1, v.t / v.dur), base = lerp(v.y0, v.y1, k), mid = lerp(v.y0, v.y1, 0.5);
  n.x = lerp(v.x0, v.x1, k); n.z = lerp(v.z0, v.z1, k);
  n.y = base + Math.max(0, v.peak - mid) * Math.sin(Math.PI * k);
  n.crouch = v.crouch && k > 0.05 && k < 0.95; n.sprint = false; n.pitch = 0;
  if (k >= 1) { n.ai.vault = null; n.y = v.y1; n.crouch = false; n.ai.prog = room.time; }
}

function breachDoor(room, n, d, dt) {
  const ai = n.ai, now = room.time;
  n.crouch = false; n.sprint = false;
  const err = turn(n, yawTo(n, d.x, d.z), TURN_COMBAT, dt);
  n.pitch = clamp(Math.atan2(d.y - 0.2 - (n.y + 1.4), Math.hypot(d.x - n.x, d.z - n.z)), -1, 1);
  if (err > 0.2 || now < (ai.doorShot || 0)) return;
  ai.doorShot = now + 0.11 + (Math.random() < 0.15 ? 0.4 : 0);
  n.fireT = now;
  const u = (Math.random() - 0.5) * d.w * 0.7, v = (Math.random() - 0.5) * d.h * 0.6, c = Math.cos(d.yaw), s = Math.sin(d.yaw);
  room.events.push(['s', n.id, r1(d.x + u * c), r1(d.y + v), r1(d.z - u * s), 0]);
  room.hitDoor(d.i, 1, u, v, n.x, n.z);
  if (d.broken) npcStats.doors++;
}

// Move toward a goal over the grid. key identifies the goal so the path is only planned again when it changes (or we stall).
function goTo(room, n, key, x, y, z, dt, maxExpand) {
  const ai = n.ai, now = room.time;
  if (ai.pathKey !== key || !ai.path || (ai.path.i >= ai.path.wps.length && Math.hypot(x - n.x, z - n.z) > 1.2)) {
    if (now < (ai.planT || 0)) return direct(n, x, z);
    const wps = plan(room, n, x, y, z, maxExpand);
    if (wps === 'busy') { ai.planT = now + 0.05; return direct(n, x, z); }
    ai.pathKey = key; ai.prog = now;
    ai.path = wps ? { wps, i: 0 } : null;
    if (!wps) { ai.planT = now + 1.5; ai.pathKey = null; return direct(n, x, z); }
  }
  if (!ai.path) return direct(n, x, z);
  return followPath(room, n, dt);
}
function direct(n, x, z) { const dx = x - n.x, dz = z - n.z, d = Math.hypot(dx, dz); return d < 0.3 ? null : [dx / d, dz / d]; }
const arrived = (n, x, z, r = 0.7) => Math.hypot(x - n.x, z - n.z) < r;

// ------------------------------------------------------------------ spawning
export function spawnNpc(room, n, initial = false) {
  const w = room.world, base = w.bases[n.team];
  navOf(room);
  const sp = base.npcSpawns[(Math.random() * base.npcSpawns.length) | 0];
  n.x = sp.x + (Math.random() - 0.5) * 0.8;
  n.z = sp.z + (Math.random() - 0.5) * 0.8;
  n.yaw = base.yaw;
  n.hp = n.maxHp; n.alive = true; n.crouch = false; n.sprint = true; n.pitch = 0;
  n.protectUntil = room.time + 2.5;
  if (n.ai && n.ai.poi != null && room.poiClaim.get(n.ai.poi) === n) room.poiClaim.delete(n.ai.poi);
  n.ai = {
    lane: (Math.random() * w.lanes.length) | 0, wp: 0, off: Math.random() * 2 - 1, mode: 'route', holdUntil: 0,
    target: null, tank: null, nextThink: room.time + Math.random() * 0.5, reactUntil: 0, stance: 0,
    burst: 0, nextShot: 0, nextBurst: 0, strafe: Math.random() < 0.5 ? -1 : 1, strafeT: 0,
    grenadeT: 0, goalX: 0, goalZ: 0, goalT: 0, moving: false,
    path: null, pathKey: null, prog: room.time, stuckN: 0, vault: null,
    poi: null, poiT: 0, detourCd: room.time + 4 + Math.random() * 6, lastSeen: null, alert: null, cover: null, coverTryT: 0, peekT: 0, peek: false,
  };
  if (initial) {
    // scatter along the lane when a room is created so the fight is already under way
    const N = w.lanes[n.ai.lane].length;
    n.ai.wp = (Math.random() * (N / 2)) | 0;
    const wp = wpOf(room, n, n.ai.wp);
    n.x = wp.x + (Math.random() - 0.5) * 3; n.z = wp.z + (Math.random() - 0.5) * 3;
    n.protectUntil = 0;
    n.y = wp.y;
  } else n.y = w.surfaceAt(n.x, n.z);
  w.collide(n, 0.4, 1.7, 0.55);
  n.y = w.groundAt(n.x, n.z, n.y + 0.3, 0.6);
}

// ------------------------------------------------------------------ perception
function eyeOf(n) {
  const ai = n.ai;
  // in cover or at a window the NPC pops up to look; otherwise a crouching soldier sees from crouch height
  return n.y + (n.crouch && ai.mode !== 'cover' && ai.mode !== 'poi' ? EYE_C : EYE);
}
function think(room, n) {
  const ai = n.ai, w = room.world, now = room.time;
  if (PEACE) { ai.target = null; ai.tank = null; return; }
  const eyeY = eyeOf(n), fx = -Math.sin(n.yaw), fz = -Math.cos(n.yaw);
  const cands = [];
  let heard = null, hd = HEAR_R;
  for (const e of room.list) {
    if (e.team === n.team || !e.alive || e.inTank >= 0 || now < e.protectUntil) continue;
    const dx = e.x - n.x, dz = e.z - n.z, d = Math.hypot(dx, dz);
    if (d > FRONT_R) continue;
    if (e.h && heroUnseen(room, n, e, d)) continue;       // cloaked or camouflaged (server/heroes.js)
    const c = d > 0.01 ? (dx * fx + dz * fz) / d : 1;
    const inView = d < NEAR_R || (c > FRONT_COS && d < FRONT_R) || (c > SIDE_COS && d < SIDE_R) || (e === ai.target && c > SIDE_COS);
    if (inView) cands.push([d - (e === ai.target ? 22 : 0), e]);
    else if (now - e.fireT < 0.4 && d < hd && !e.quiet) { hd = d; heard = e; }
  }
  cands.sort((a, b) => a[0] - b[0]);
  let best = null;
  for (let i = 0; i < Math.min(4, cands.length); i++) {
    const e = cands[i][1];
    if (w.los(n.x, eyeY, n.z, e.x, e.y + (e.crouch ? 1.0 : 1.55), e.z)) { best = e; break; }
  }
  if (best !== ai.target) {
    if (best) {
      const d = Math.hypot(best.x - n.x, best.z - n.z);
      // spotting is not instant: longer at range, longer still if he was not the one we were already watching
      ai.reactUntil = now + 0.3 + Math.random() * 0.45 + d / 220;
      ai.stance = d < 40 ? (Math.random() < 0.6 ? 1 : 0) : 0;
      ai.burst = 0; ai.nextBurst = 0;
      ai.alert = null; ai.engT = now;
    } else if (ai.target && alive(room, ai.target)) {
      const t = ai.target; ai.lastSeen = { x: t.x, y: t.y, z: t.z, t: now, e: t };
    }
    ai.target = best;
  }
  if (best) ai.lastSeen = { x: best.x, y: best.y, z: best.z, t: now, e: best };
  else if (heard && !ai.alert) ai.alert = { x: heard.x, z: heard.z, t: now + 0.3 + Math.random() * 0.4, until: now + 3.5 };
  // occupied enemy armour nearby takes priority: close in and throw AT grenades
  ai.tank = null;
  let bd = best ? 32 : 75;
  for (const t of room.tanks) {
    if (!t.alive || t.team === n.team || t.driver < 0) continue;
    const d = Math.hypot(t.x - n.x, t.z - n.z);
    if (d < bd) { bd = d; ai.tank = t; }
  }
  if (ai.tank) ai.target = null;
}

/** The room calls this when an NPC takes a hit. Shot from somewhere he was not looking, he flinches first, then turns. */
export function onNpcHit(room, n, a) {
  if (!n.alive || !a || a === n || a.team === n.team || PEACE) return;
  const ai = n.ai, now = room.time;
  if (a === ai.target) return;
  const dx = a.x - n.x, dz = a.z - n.z, d = Math.hypot(dx, dz) || 1;
  const c = (dx * -Math.sin(n.yaw) + dz * -Math.cos(n.yaw)) / d;
  if (c > 0.5) { ai.nextThink = Math.min(ai.nextThink, now + 0.1); return; }    // in front of him: he will see the shooter shortly
  if (ai.alert && ai.alert.e === a && now < ai.alert.until) { ai.alert.x = a.x; ai.alert.z = a.z; return; }
  npcStats.flanked++;
  // startled: 0.35–0.8 s before he even starts to turn (longer if he was busy with someone else), then a human-speed turn
  ai.alert = { x: a.x, z: a.z, e: a, t: now + 0.35 + Math.random() * 0.45 + (ai.target ? 0.2 : 0), until: now + 5, hit: true };
  ai.target = null; ai.burst = 0;
  if (ai.mode === 'cover') ai.cover = null;
  ai.flinchUntil = now + 0.25;
}

// ------------------------------------------------------------------ shooting
// No dice-roll hits: an NPC has an aim point that follows the target with a human lag (and only partly leads him), wobbles a
// little, and every round leaves along that line inside a spread cone. Only a round whose line actually passes through the
// target's body counts. So a soldier that sprints across, drops, dashes or super-jumps is shot behind / under, rounds at range
// scatter, the first rounds of an engagement go wide while the aim settles, and bursts climb.
const AIM = {
  lag: 0.3,          // s: time constant of the aim point chasing the target
  lead: 0.1,         // s of target motion the NPC leads by (less than the lag, so a moving target is trailed)
  settle: 1.2,       // m (+4 % of the range): how far off the first look at a new target is
  sway: 0.13,        // m at 10 m: slow wander of the aim point
  spread: 2.8,       // deg: base cone (stood still, first round)
  moving: 1.4,       // deg extra while walking / strafing
  crouchK: 0.8,      // spread x this when crouched / braced
  bloom: 0.5,        // deg per round already fired in the burst
  bloomMax: 2.5,
  shaken: 2.0,       // deg extra for a moment after being hit
  vsPlayer: 1.25,    // spread x this against players (they are the ones having fun)
  bodyR: 0.36, head: 0.26,
};
const DEG = Math.PI / 180;
// the point he is aiming at, chasing the target; reset (badly off) when he switches to someone new
function trackAim(room, n, tgt, dt) {
  const ai = n.ai, tx = tgt.x, ty = tgt.y + (tgt.crouch ? 0.85 : 1.2), tz = tgt.z;
  const stale = room.time - (ai.aimT || 0) > 1.2; ai.aimT = room.time;
  if (ai.aimFor !== tgt || !ai.aim || stale) {
    const d = Math.hypot(tx - n.x, tz - n.z), e = AIM.settle + d * 0.04, a = Math.random() * Math.PI * 2;
    ai.aimFor = tgt; ai.tp = { x: tx, y: ty, z: tz }; ai.tv = { x: 0, y: 0, z: 0 };
    ai.aim = { x: tx + Math.cos(a) * e, y: ty + (Math.random() - 0.3) * e * 0.6, z: tz + Math.sin(a) * e };
    ai.sway = { x: 0, y: 0, z: 0 };
    return;
  }
  // what he sees the target doing (smoothed): he reacts to motion, he does not know the input
  const k = Math.min(1, dt * 8);
  if (dt > 0) {
    ai.tv.x += ((tx - ai.tp.x) / dt - ai.tv.x) * k; ai.tv.y += ((ty - ai.tp.y) / dt - ai.tv.y) * k; ai.tv.z += ((tz - ai.tp.z) / dt - ai.tv.z) * k;
  }
  ai.tp.x = tx; ai.tp.y = ty; ai.tp.z = tz;
  // aim point chases the (slightly led) target; slower to follow when the target moves fast across his view
  const d = Math.hypot(tx - n.x, tz - n.z) || 1;
  const fast = Math.hypot(ai.tv.x, ai.tv.y * 1.3, ai.tv.z);
  const lag = AIM.lag * (1 + Math.min(1.5, fast / 8));
  const c = 1 - Math.exp(-dt / lag);
  ai.aim.x += (tx + ai.tv.x * AIM.lead - ai.aim.x) * c;
  ai.aim.y += (ty - ai.aim.y) * (1 - Math.exp(-dt / (lag * 1.7)));     // people follow up-and-down motion worse, and do not lead it
  ai.aim.z += (tz + ai.tv.z * AIM.lead - ai.aim.z) * c;
  // slow wobble that grows with range
  const sw = AIM.sway * (d / 10), j = Math.min(1, dt * 1.5);
  ai.sway.x += ((Math.random() - 0.5) * 2 * sw - ai.sway.x) * j; ai.sway.y += ((Math.random() - 0.5) * sw - ai.sway.y) * j; ai.sway.z += ((Math.random() - 0.5) * 2 * sw - ai.sway.z) * j;
}
// distance along the unit ray (o, dir) to the target's body (a vertical cylinder), or -1; rayBody.head says if it was the head
function rayBody(ox, oy, oz, dx, dy, dz, t) {
  const r = AIM.bodyR, h = t.crouch ? 1.25 : 1.8, rx = ox - t.x, rz = oz - t.z, a = dx * dx + dz * dz;
  if (a < 1e-9) return -1;
  const b = rx * dx + rz * dz, cc = rx * rx + rz * rz - r * r, disc = b * b - a * cc;
  if (disc < 0) return -1;
  const sq = Math.sqrt(disc);
  for (const s of [(-b - sq) / a, (-b + sq) / a]) {
    if (s < 0) continue;
    const y = oy + dy * s - t.y;
    if (y >= 0 && y <= h) { rayBody.head = y > h - AIM.head; return s; }
  }
  return -1;
}
function fire(room, n, tgt, d) {
  const w = room.world, ai = n.ai, now = room.time;
  n.fireT = now;
  const ox = n.x, oy = n.y + (n.crouch ? 1.0 : 1.45), oz = n.z;
  // spread: base, walking, braced, recoil climb within the burst, shaken by a hit
  let sp = AIM.spread + (ai.moving ? AIM.moving : 0) + Math.min(AIM.bloomMax, (ai.shotsInBurst || 0) * AIM.bloom) + (now - n.lastDamageT < 1.2 ? AIM.shaken : 0);
  if (n.crouch && !ai.moving) sp *= AIM.crouchK;
  if (tgt.isPlayer) sp *= AIM.vsPlayer;
  ai.shotsInBurst = (ai.shotsInBurst || 0) + 1;
  // the line he means: eye to aim point (+ wobble), climbing a little with each round of the burst
  const climb = (ai.shotsInBurst - 1) * 0.012 * d;
  let dx = ai.aim.x + ai.sway.x - ox, dy = ai.aim.y + ai.sway.y + climb - oy, dz = ai.aim.z + ai.sway.z - oz;
  let l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  // scatter inside the cone (gaussian-ish, sp ~ 2 sigma)
  const ang = (Math.random() + Math.random() + Math.random() - 1.5) * 0.67 * sp * DEG, rot = Math.random() * Math.PI * 2;
  const ux = -dz, uz = dx, ul = Math.hypot(ux, uz) || 1;                    // horizontal perpendicular
  const vx = -dy * dx, vy = dx * dx + dz * dz, vz = -dy * dz, vl = Math.hypot(vx, vy, vz) || 1;   // up-ish perpendicular
  const cs = Math.cos(rot) * Math.tan(ang), sn = Math.sin(rot) * Math.tan(ang);
  dx += (ux / ul) * cs + (vx / vl) * sn; dy += (vy / vl) * sn; dz += (uz / ul) * cs + (vz / vl) * sn;
  l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
  const range = d + 70;
  const wall = w.raycast(ox, oy, oz, dx, dy, dz, range);
  const tw = wall ? wall.t : range;
  const tb = rayBody(ox, oy, oz, dx, dy, dz, tgt), head = rayBody.head;
  npcStats.shots = (npcStats.shots || 0) + 1;
  if (tb >= 0 && tb < tw) {
    npcStats.hits = (npcStats.hits || 0) + 1;
    const dmg = lerp(NPC.damage[0], NPC.damage[1], Math.random()) * (head ? 2 : 1);
    room.events.push(['s', n.id, r1(ox + dx * tb), r1(oy + dy * tb), r1(oz + dz * tb), 0]);
    room.shootSoldier(n, tgt, dmg, head, 'npc');
    return;
  }
  const hit = wall;
  if (hit && hit.o && hit.o.win !== undefined) { const g = w.windows[hit.o.win]; room.hitWindow(g.i, 1, (hit.x - g.x) * Math.cos(g.yaw) - (hit.z - g.z) * Math.sin(g.yaw), hit.y - g.y, ox, oz); }
  else if (hit && hit.o && hit.o.door !== undefined) { const dd = w.doors[hit.o.door]; room.hitDoor(dd.i, 1, (hit.x - dd.x) * Math.cos(dd.yaw) - (hit.z - dd.z) * Math.sin(dd.yaw), hit.y - dd.y, ox, oz); }
  room.events.push(['s', n.id, r1(ox + dx * tw), r1(oy + dy * tw), r1(oz + dz * tw), 0]);
}
// face the target and shoot in bursts once the reaction time is over and the muzzle is on him
function engage(room, n, tgt, dt) {
  const ai = n.ai, now = room.time;
  const dx = tgt.x - n.x, dz = tgt.z - n.z, d = Math.hypot(dx, dz) || 0.01;
  trackAim(room, n, tgt, dt);
  const err = turn(n, yawTo(n, ai.aim.x, ai.aim.z), TURN_COMBAT, dt);
  n.pitch = clamp(Math.atan2(ai.aim.y - (n.y + 1.4), Math.hypot(ai.aim.x - n.x, ai.aim.z - n.z)), -1, 1);
  if (now < ai.reactUntil || err > AIM_TOL || now < (ai.flinchUntil || 0)) return;
  // a target that is flying about (super jump, dash) is not worth wasting a burst on: wait for him to come down
  const vy = ai.tv ? Math.abs(ai.tv.y) : 0;
  if (ai.burst === 0 && vy > 6 && Math.random() < 0.7) { ai.nextBurst = Math.max(ai.nextBurst, now + 0.25); return; }
  if (ai.burst > 0) {
    if (now >= ai.nextShot) {
      fire(room, n, tgt, d);
      ai.nextShot = now + (0.1 + Math.random() * 0.03) * (now < n.frenzyUntil ? 0.8 : 1);   // frenzyUntil: the Ravager's war cry
      if (--ai.burst === 0) { ai.nextBurst = now + 0.45 + Math.random() * 1.1 + d / 120; ai.shotsInBurst = 0; }
    }
  } else if (now >= ai.nextBurst) { ai.burst = d > 50 ? 2 + ((Math.random() * 3) | 0) : 3 + ((Math.random() * 4) | 0); ai.shotsInBurst = 0; }
}

// ------------------------------------------------------------------ cover
// A spot within a few metres that hides a crouching soldier from the threat but lets him shoot when he stands up.
function findCover(room, n, th, forward) {
  const t0 = performance.now(), r = findCover_(room, n, th, forward), ms = performance.now() - t0;
  npcStats.coverMs = (npcStats.coverMs || 0) + ms; npcStats.maxCover = Math.max(npcStats.maxCover || 0, ms);
  return r;
}
function findCover_(room, n, th, forward) {
  const nav = room.nav, w = room.world, ty = th.y + 1.45;
  const dSelf = Math.hypot(th.x - n.x, th.z - n.z);
  const start = nav.nearest(n.x, n.z, n.y);
  if (start < 0) return null;
  const comp = nav.comp[start];
  let best = null, bs = Infinity;
  const a0 = Math.random() * Math.PI * 2, tried = new Set();
  for (let k = 0; k < 14; k++) {
    const a = a0 + (k / 14) * Math.PI * 2;
    for (const r of [1.6, 3.2, 5, 7.5]) {
      const i = nav.nearest(n.x + Math.sin(a) * r, n.z + Math.cos(a) * r, n.y, 0.5);
      if (i < 0 || tried.has(i) || nav.comp[i] !== comp) continue;
      tried.add(i);
      const x = nav.nodeX(i), y = nav.nodeY[i], z = nav.nodeZ(i);
      if (Math.abs(y - n.y) > 1.3) continue;
      const dT = Math.hypot(th.x - x, th.z - z);
      if (dT < 7) continue;
      let taken = false;
      for (const o of room.npcs) if (o !== n && o.alive && (Math.hypot(o.x - x, o.z - z) < 1.3 || (o.ai.cover && Math.hypot(o.ai.cover.x - x, o.ai.cover.z - z) < 1.3))) { taken = true; break; }
      if (taken) continue;
      if (w.los(th.x, ty, th.z, x, y + 0.95, z)) continue;               // a crouching man there would still be seen
      const peek = w.los(x, y + EYE, z, th.x, ty - 0.3, th.z);
      const score = r + (peek ? 0 : 5) + (forward ? (dT - dSelf) * 0.8 : Math.max(0, dT - dSelf) * 0.3);
      if (score < bs) { bs = score; best = { x, y, z, peek }; }
    }
  }
  return best;
}

// ------------------------------------------------------------------ going round
// An NPC trading shots at middle range may break off and go round: a path to a spot beside or behind the enemy that keeps
// out of the lane of fire between the two of them — by the side lanes, through a house, round the block. He runs it
// without shooting and looks for his man again where he comes out. Never more than a third of a team at once.
const FLANK_MIN = 14, FLANK_MAX = 60;
function tryFlank(room, n, e) {
  const nav = room.nav, w = room.world, ai = n.ai, now = room.time;
  ai.flankCd = now + 4 + Math.random() * 5;                 // when to think about it again
  if (room.navBudget <= 0 || Math.random() > 0.7) return false;
  const dx = e.x - n.x, dz = e.z - n.z, d = Math.hypot(dx, dz);
  if (d < FLANK_MIN || d > FLANK_MAX || Math.abs(e.y - n.y) > 3) return false;
  let busy = 0, mates = 0;
  for (const o of room.npcs) if (o.alive && o.team === n.team) { mates++; if (o.ai.mode === 'flank') busy++; }
  if (busy >= Math.max(1, Math.floor(mates / 3))) return false;
  const ux = dx / d, uz = dz / d, s = nav.nearest(n.x, n.z, n.y);
  if (s < 0) return false;
  // where to come out: beside him or behind him, on either hand — best where he cannot see it from where he stands
  const side = Math.random() < 0.5 ? 1 : -1, cands = [];
  for (const sg of [side, -side]) for (const [f, l] of [[4, 9], [0, 11], [8, 6]]) {
    const t = nav.nearest(e.x + ux * f - uz * sg * l, e.z + uz * f + ux * sg * l, e.y, 2.5);
    if (t < 0 || nav.comp[t] !== nav.comp[s] || Math.abs(nav.nodeY[t] - e.y) > 1.5) continue;
    const tx = nav.nodeX(t), tz = nav.nodeZ(t);
    if (Math.hypot(tx - e.x, tz - e.z) < 5) continue;
    cands.push([w.los(e.x, e.y + 1.5, e.z, tx, nav.nodeY[t] + 1.2, tz) ? 1 : 0, t]);
  }
  if (!cands.length) return false;
  cands.sort((a, b) => a[0] - b[0]);
  const t = cands[0][1];
  // the ground between the two of us costs dear (a corridor that widens towards him)
  const avoid = (j) => {
    const px = nav.nodeX(j) - n.x, pz = nav.nodeZ(j) - n.z, a = px * ux + pz * uz;
    if (a < 3 || a > d + 6) return 0;
    const off = Math.abs(pz * ux - px * uz), wd = 9 + a * 0.15;
    return off < wd ? 0.8 + 2.4 * (1 - off / wd) : 0;
  };
  room.navBudget--;
  const doors = w.doors, t0 = performance.now();
  const path = nav.search(s, t, { maxExpand: 12000, doorCost: (i) => (doors[i].broken ? 0 : 3), avoid });
  const ms = performance.now() - t0; npcStats.searchMs += ms; npcStats.paths++; npcStats.maxSearch = Math.max(npcStats.maxSearch || 0, ms);
  if (!path) return false;
  // worth it only if it is not a march and most of it is out of his sight (houses between: on open ground there is no going round)
  let len = 0, wide = 0, seen = 0, looks = 0;
  for (let i = 1; i < path.length; i++) {
    const x = nav.nodeX(path[i]), z = nav.nodeZ(path[i]);
    len += Math.hypot(x - nav.nodeX(path[i - 1]), z - nav.nodeZ(path[i - 1]));
    wide = Math.max(wide, Math.abs((z - n.z) * ux - (x - n.x) * uz));
    if (i % 8 === 4) { looks++; if (w.los(e.x, e.y + 1.5, e.z, x, nav.nodeY[path[i]] + 1.2, z)) seen++; }
  }
  if (wide < 6 || len > d * 3.2 + 30 || len > 140 || seen > looks * 0.45) return false;
  releasePoi(room, n);
  ai.cover = null; ai.mode = 'flank';
  ai.flank = { x: nav.nodeX(t), y: nav.nodeY[t], z: nav.nodeZ(t), e, t0: now, until: now + len / 4 + 8, key: 'flank' + n.id + ':' + ((now * 10) | 0) };
  ai.path = { wps: nav.toWaypoints(path), i: 0 }; ai.pathKey = ai.flank.key; ai.prog = now;
  ai.flankCd = now + 20 + Math.random() * 15;
  npcStats.flank = (npcStats.flank || 0) + 1;
  if (DBG) console.log('nav: flank', n.id, r1(n.x), r1(n.z), '->', r1(ai.flank.x), r1(ai.flank.z), 'round', e.id, 'at', r1(e.x), r1(e.z), 'len', r1(len), 'direct', r1(d), 'wide', r1(wide), 'seen', seen + '/' + looks);
  return true;
}
// run the way round; null when it is over (he is there, his man is dead, or it has taken too long)
function flankMove(room, n, dt) {
  const ai = n.ai, f = ai.flank, now = room.time;
  if (!f || now > f.until || !alive(room, f.e)) { rejoinLane(room, n); return null; }
  if (arrived(n, f.x, f.z, 1.6)) {
    // out on his flank: look for him where he is making his noise
    ai.flank = null; ai.mode = 'search'; ai.searchUntil = now + 10; ai.path = null; ai.pathKey = null;
    ai.lastSeen = { x: f.e.x, y: f.e.y, z: f.e.z, t: now, e: f.e };
    npcStats.flankDone = (npcStats.flankDone || 0) + 1;
    return null;
  }
  return goTo(room, n, f.key, f.x, f.y, f.z, dt, 26000);
}

// ------------------------------------------------------------------ lane / detours
function rejoinLane(room, n) {
  // the waypoint that makes for the shortest way on to the end of the lane: never back to one already passed
  const ai = n.ai, lane = room.world.lanes[ai.lane];
  if (ai.wp < lane.length) {
    let best = ai.wp, bc = 1e9, rest = 0;
    for (let i = lane.length - 1; i >= ai.wp; i--) {
      const q = wpOf(room, n, i);
      if (i < lane.length - 1) { const r = wpOf(room, n, i + 1); rest += Math.hypot(r.x - q.x, r.z - q.z); }
      const dq = Math.hypot(q.x - n.x, q.z - n.z), c = 2 * dq + rest;
      if (i > ai.wp && dq > 40) continue;                 // (as the crow flies is no measure in the lanes: never jump far ahead)
      if (c < bc) { bc = c; best = i; }
    }
    ai.wp = best;
  }
  if (DBG && ai.flank) console.log('nav: flank off', n.id, r1(n.x), r1(n.z), 'after', r1(room.time - ai.flank.t0), 's');
  ai.mode = 'route'; ai.wpT = room.time; ai.path = null; ai.pathKey = null; ai.flank = null;
}
function releasePoi(room, n) {
  const ai = n.ai;
  if (ai.poi != null && room.poiClaim.get(ai.poi) === n) room.poiClaim.delete(ai.poi);
  ai.poi = null;
}
// at a lane waypoint: sometimes break off to a house window, the tower, the inn, or take the tunnel
function pickDetour(room, n) {
  const ai = n.ai, w = room.world, pois = room.nav.pois, now = room.time;
  if (now < ai.detourCd) return false;
  ai.detourCd = now + 6 + Math.random() * 8;
  if (Math.random() > 0.3) return false;
  const eb = w.bases[1 - n.team], ahead = Math.sign(eb.x - n.x);
  const lane = w.lanes[ai.lane], opts = [];
  let wsum = 0;
  for (const p of pois) {
    const d = Math.hypot(p.x - n.x, p.z - n.z);
    if (d < 4 || d > 36 || (p.x - n.x) * ahead < -6) continue;
    const c = room.poiClaim.get(p.i);
    if (c && c.alive && c.ai.poi === p.i) continue;
    let wt = p.kind === 'tower' ? 4 : p.kind === 'window' ? 1 : p.kind === 'tunnel' ? 0 : p.kind === 'corner' ? 1.2 : 1.6;
    if (p.kind === 'tunnel') {
      // worth it when the other end is further along this NPC's lane
      const o = pois.find((q) => q.kind === 'tunnel' && q !== p);
      const near = (q) => { let bi = 0, bd = 1e9; for (let i = 0; i < lane.length; i++) { const r = wpOf(room, n, i), dd = Math.hypot(r.x - q.x, r.z - q.z); if (dd < bd) { bd = dd; bi = i; } } return [bi, bd]; };
      const [ip, dp] = near(p), [io, dq] = near(o);
      if (o && io > ip + 1 && ai.wp <= ip + 1 && dp < 30 && dq < 30) { wt = 5; p.exit = o; p.exitWp = io; }
    }
    if (wt <= 0) continue;
    opts.push([wt, p]); wsum += wt;
  }
  if (!opts.length) return false;
  let r = Math.random() * wsum, pick = opts[0][1];
  for (const [wt, p] of opts) { if ((r -= wt) <= 0) { pick = p; break; } }
  ai.poi = pick.i; room.poiClaim.set(pick.i, n); ai.wp++;
  if (DBG) console.log('nav: detour', pick.kind, n.id, 'from', r1(n.x), r1(n.z), 'lane', ai.lane, 'opts', opts.map(([wt, p]) => p.kind[0] + wt).join(''));
  ai.mode = pick.kind === 'tunnel' ? 'transit' : 'poi'; ai.poiT = 0; ai.path = null; ai.pathKey = null;
  ai.transit = pick.kind === 'tunnel' ? { enter: pick, exit: pick.exit, exitWp: pick.exitWp, stage: 0 } : null;
  return true;
}

// ------------------------------------------------------------------ main update
export function updateNpc(room, n, dt) {
  const ai = n.ai, now = room.time, w = room.world;
  navOf(room);
  if (ai.vault) { stepVault(room, n, dt); return; }
  if (now >= ai.nextThink) { ai.nextThink = now + 0.25 + Math.random() * 0.2; think(room, n); }
  let tgt = ai.target;
  if (tgt && !alive(room, tgt)) tgt = ai.target = null;
  let tank = ai.tank;
  if (tank && (!tank.alive || tank.driver < 0)) tank = ai.tank = null;
  if (ai.alert && (now > ai.alert.until || (ai.alert.e && !alive(room, ai.alert.e)))) ai.alert = null;
  if (ai.lastSeen && (!alive(room, ai.lastSeen.e) || now - ai.lastSeen.t > 12)) ai.lastSeen = null;

  let move = null, speed = 0, faceMove = true;
  const px = n.x, pz = n.z;

  if (tank) {
    // armour: close in and throw AT grenades
    if (ai.mode === 'cover' || ai.mode === 'search' || ai.mode === 'flank') { ai.mode = 'route'; ai.flank = null; }
    const d = Math.hypot(tank.x - n.x, tank.z - n.z);
    n.crouch = false; n.pitch = 0;
    if (d > NPC.grenadeRange * 0.75) { move = goTo(room, n, 'tank' + tank.id + ((now / 2) | 0), tank.x, tank.y, tank.z, dt); speed = NPC.runSpeed; }
    else { turn(n, yawTo(n, tank.x, tank.z), TURN_COMBAT, dt); faceMove = false; }
    if (d < NPC.grenadeRange && now > ai.grenadeT) {
      ai.grenadeT = now + NPC.grenadeCooldown + Math.random() * 2;
      room.throwGrenade(n, tank.x + (Math.random() - 0.5) * 4, tank.y + 0.3, tank.z + (Math.random() - 0.5) * 4);
    }
  } else if (tgt) {
    const d = Math.hypot(tgt.x - n.x, tgt.z - n.z);
    faceMove = false;
    n.sprint = false;
    if (ai.mode === 'flank' && (!ai.flank || d < 9 || (d < 22 && now - ai.flank.t0 > 2.5))) { if (ai.flank && tgt === ai.flank.e) npcStats.flankDone = (npcStats.flankDone || 0) + 1; rejoinLane(room, n); }       // came out on top of him (or he came to us): fight
    if (ai.mode === 'flank') {
      // going round: no stopping to shoot
      move = flankMove(room, n, dt); speed = NPC.runSpeed; faceMove = true; n.crouch = false; n.pitch = 0;
    } else if (ai.mode === 'poi' && ai.poiT > 0) {
      // holding a window / the belfry: stand up to shoot, duck between bursts
      n.crouch = ai.burst === 0 && now < ai.nextBurst - 0.2;
      engage(room, n, tgt, dt);
    } else if (ai.mode === 'cover' && ai.cover) {
      const c = ai.cover;
      if (!arrived(n, c.x, c.z, 0.5)) { move = goTo(room, n, 'cover' + c.x + ',' + c.z, c.x, c.y, c.z, dt, 6000); speed = 4.2; n.crouch = false; engage(room, n, tgt, dt); }
      else {
        // peek cycle: hidden a moment, up for a burst or two
        if (now > ai.peekT) { ai.peek = !ai.peek; ai.peekT = now + (ai.peek ? 1.6 + Math.random() * 1.6 : 0.8 + Math.random() * 1.4); }
        n.crouch = !ai.peek;
        if (ai.peek) engage(room, n, tgt, dt); else turn(n, yawTo(n, tgt.x, tgt.z), TURN_COMBAT, dt);
        // bound forward to closer cover now and then, or give up the spot when it no longer hides us
        if (now > ai.coverUntil) {
          ai.coverUntil = now + 6 + Math.random() * 6;
          if (d > 20 && room.coverBudget-- > 0) { const nc = findCover(room, n, tgt, true); if (nc && Math.hypot(nc.x - tgt.x, nc.z - tgt.z) < d - 2) ai.cover = nc; }
        }
      }
    } else if (d > ENGAGE_R) {
      // far away: keep pushing along the route, walking, shooting when the muzzle comes round
      if (ai.mode === 'cover' || ai.mode === 'search') rejoinLane(room, n);
      if (ai.mode === 'poi' && ai.poiT > 0) n.crouch = false;
      else { const r = travel(room, n, dt); move = r[0]; speed = Math.min(r[1], NPC.walkSpeed); n.crouch = false; }
      engage(room, n, tgt, dt);
    } else {
      // close enough to fight: get into cover if there is any near, otherwise strafe or kneel — or, after a few seconds
      // of getting nowhere, break off and go round him
      if (ai.mode !== 'transit' && ai.mode !== 'poi' && now > (ai.flankCd || 0) && now - (ai.engT || now) > 2.5) tryFlank(room, n, tgt);
      if (ai.mode === 'flank') { /* off he goes (next tick) */ }
      else if (ai.mode !== 'cover' && now > ai.coverTryT && room.coverBudget-- > 0 && ai.mode !== 'transit') {
        ai.coverTryT = now + 2.5 + Math.random() * 2;
        const c = findCover(room, n, tgt, false);
        if (c) { releasePoi(room, n); ai.mode = 'cover'; ai.cover = c; ai.coverUntil = now + 7 + Math.random() * 6; ai.peek = false; ai.peekT = 0; npcStats.cover++; }
      }
      if (ai.mode !== 'cover') {
        if (ai.stance === 1) {
          if (now > ai.strafeT) { ai.strafe = -ai.strafe; ai.strafeT = now + 0.8 + Math.random() * 1.4; }
          const dx = tgt.x - n.x, dz = tgt.z - n.z, l = d || 1;
          move = [(dz / l) * ai.strafe, (-dx / l) * ai.strafe]; speed = 2.8; n.crouch = false;
        } else n.crouch = true;
        engage(room, n, tgt, dt);
      }
    }
  } else {
    n.pitch = 0;
    if (ai.mode === 'cover') { ai.cover = null; ai.mode = ai.lastSeen ? 'search' : 'route'; if (ai.mode === 'route') rejoinLane(room, n); }
    if (ai.mode === 'flank' && !(ai.alert && ai.alert.hit)) {
      // going round, out of his sight: run (the firing he hears is the fight he left)
      move = flankMove(room, n, dt); speed = NPC.runSpeed; n.crouch = false; faceMove = true;
    } else if (ai.alert && now >= ai.alert.t) {
      // something shot at us / gunfire nearby: turn to it at human speed and look before doing anything else
      const err = turn(n, yawTo(n, ai.alert.x, ai.alert.z), TURN_COMBAT, dt);
      faceMove = false; n.crouch = !!ai.alert.hit;
      if (err < 0.25 && !ai.alert.looked) { ai.alert.looked = true; ai.nextThink = Math.min(ai.nextThink, now + 0.05); ai.alert.until = Math.min(ai.alert.until, now + 1.2); }
      if (err < 0.25 && ai.alert.e && now > ai.alert.until - 0.3 && !ai.lastSeen) ai.lastSeen = { x: ai.alert.x, y: n.y, z: ai.alert.z, t: now, e: ai.alert.e };
    } else if (ai.alert && now < ai.alert.t) {
      n.crouch = !!ai.alert.hit; faceMove = false;   // flinch: frozen for a moment
    } else if (ai.lastSeen && ai.mode !== 'poi' && ai.mode !== 'transit' && Math.hypot(ai.lastSeen.x - n.x, ai.lastSeen.z - n.z) < 40) {
      // lost him: go and look where he was last seen — into the house, up the stairs, down the cellar
      if (ai.mode !== 'search') { ai.mode = 'search'; ai.searchUntil = now + 14; npcStats.search++; }
      const L = ai.lastSeen;
      if (arrived(n, L.x, L.z, 1.2) || now > ai.searchUntil) { ai.lastSeen = null; rejoinLane(room, n); }
      else { move = goTo(room, n, 'search' + ((L.t * 10) | 0), L.x, L.y, L.z, dt, 30000); speed = 3.4; n.crouch = false; faceMove = true; }
    } else {
      if (ai.mode === 'search') rejoinLane(room, n);
      const r = travel(room, n, dt); move = r[0]; speed = r[1]; faceMove = r[2];
    }
  }

  // ---- move
  ai.moving = !!move && speed > 0;
  if (ai.moving) {
    if (now < n.frenzyUntil) speed *= 1.25;
    n.x += move[0] * speed * dt; n.z += move[1] * speed * dt;
    w.collide(n, 0.4, 1.7, 0.55);
    if (faceMove) turn(n, Math.atan2(-move[0], -move[1]), TURN_MOVE, dt);
    n.sprint = faceMove && speed > 4;
    // stalled (a door we did not see, another soldier, a bad link): plan again; give the goal up after a few tries
    if (Math.hypot(n.x - px, n.z - pz) > speed * dt * 0.3) { if (now - ai.prog > 0.4) ai.prog = now - 0.4; }
    if (now - ai.prog > 1.6) {
      ai.prog = now; ai.stuckN++; npcStats.stuck++;
      ai.path = null; ai.pathKey = null;
      if (ai.stuckN >= 3) { ai.stuckN = 0; releasePoi(room, n); ai.cover = null; ai.lastSeen = null; ai.wp++; rejoinLane(room, n); }
    }
  } else { n.sprint = false; ai.prog = now; }
  if (Math.hypot(n.x - px, n.z - pz) > 0.02) ai.stuckN = Math.max(0, ai.stuckN - dt * 0.2);
  const py = n.y;
  n.y = w.groundAt(n.x, n.z, n.y, 0.6);
  if (py - n.y > 1.2 && ai.path) { ai.path = null; ai.pathKey = null; npcStats.falls = (npcStats.falls || 0) + 1; }   // fell off something: plan again from here
}

// non-combat movement for the current errand: to a held spot, through the tunnel, or along the lane. Returns [move, speed, faceMove].
function travel(room, n, dt) {
  const ai = n.ai, now = room.time;
  let move = null, speed = 0, faceMove = true;
  if (ai.mode === 'poi') {
    const p = room.nav.pois[ai.poi];
    if (ai.poiT === 0) {
      move = goTo(room, n, 'poi' + p.i, p.x, p.y, p.z, dt, 40000); speed = NPC.runSpeed; n.crouch = false;
      if (arrived(n, p.x, p.z, 0.6) && Math.abs(n.y - p.y) < 1) {
        ai.poiT = now + (p.kind === 'tower' ? 35 + Math.random() * 30 : p.kind === 'corner' ? 7 + Math.random() * 9 : 14 + Math.random() * 18);
        npcStats.poi++; if (p.kind === 'tower') npcStats.tower++;
      } else if (!ai.path && now - ai.failT < 0.1) { releasePoi(room, n); rejoinLane(room, n); }
    } else {
      turn(n, p.yaw, TURN_MOVE * 0.5, dt); faceMove = false; n.crouch = p.kind === 'window' || p.kind === 'balcony' || p.kind === 'upper' || p.kind === 'corner';
      if (now > ai.poiT) { releasePoi(room, n); rejoinLane(room, n); }
    }
  } else if (ai.mode === 'transit') {
    const T = ai.transit, p = T.stage === 0 ? T.enter : T.exit;
    move = goTo(room, n, 'transit' + T.stage, p.x, p.y, p.z, dt, 60000); speed = NPC.runSpeed; n.crouch = false;
    if (arrived(n, p.x, p.z, 1.0) && Math.abs(n.y - p.y) < 1) {
      if (T.stage === 0) { T.stage = 1; npcStats.tunnel++; }
      else { releasePoi(room, n); ai.wp = Math.max(ai.wp, T.exitWp); rejoinLane(room, n); }
    } else if (!ai.path && now - ai.failT < 0.1) { releasePoi(room, n); rejoinLane(room, n); }
  } else {
    if (ai.mode !== 'route' && ai.mode !== 'hold') rejoinLane(room, n);
    move = routeMove(room, n, dt);
    speed = ai.mode === 'hold' ? 0 : NPC.runSpeed;
  }
  return [move, speed, faceMove];
}

// follow the lane (and harass the enemy camp at its end)
function routeMove(room, n, dt) {
  const ai = n.ai, w = room.world, now = room.time, lane = w.lanes[ai.lane];
  if (ai.mode === 'hold') {
    n.crouch = true;
    if (now >= ai.holdUntil) { ai.mode = 'route'; ai.wp++; }
    return null;
  }
  n.crouch = false;
  if (ai.wp >= lane.length) {
    // reached the enemy base perimeter: harass it from a ring around the base
    const eb = w.bases[1 - n.team];
    if (now > ai.goalT || Math.hypot(ai.goalX - n.x, ai.goalZ - n.z) < 4) {
      const ring = eb.ring || [46, 26], a = eb.yaw + Math.PI + (Math.random() - 0.5) * 2.6, r = ring[0] + Math.random() * ring[1];
      ai.goalX = clamp(eb.x - Math.sin(a) * -r, -300, 300); ai.goalZ = eb.z - Math.cos(a) * -r;
      ai.goalT = now + 5 + Math.random() * 6;
    }
    return goTo(room, n, 'ring' + ai.goalT, ai.goalX, w.surfaceAt(ai.goalX, ai.goalZ), ai.goalZ, dt, 20000);
  }
  const wp = wpOf(room, n, ai.wp);
  const k = ai.off * (wp.w || 2) * (wp.hold ? 0.8 : 1), tx = wp.x + (wp.nx || 0) * k, tz = wp.z + (wp.nz || 0) * k;   // spread across the street
  const d = Math.hypot(tx - n.x, tz - n.z);
  if (d < (wp.hold ? 1.6 : 3.2)) {
    ai.wpT = now;
    if (pickDetour(room, n)) return null;
    if (wp.hold && Math.random() < 0.6) { ai.mode = 'hold'; ai.holdUntil = now + 1.5 + Math.random() * 4; }
    else ai.wp++;
    return null;
  }
  // wedged on the way for a long time: pick the route up at the nearest waypoint
  if (now - (ai.wpT || now) > 25) rejoinLane(room, n);
  return goTo(room, n, 'lane' + ai.lane + ':' + ai.wp, tx, wp.y, tz, dt, 25000);
}
