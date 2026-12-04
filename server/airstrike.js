// Air raid, server side: the timetable of one room's raids and the damage each bomb does.
// Hooked in from the main loop (server/main.js), once per tick per occupied room, just before the room's own tick, so
// what a bomb does goes out with that tick's snapshot. Everything is kept on `room.air`; the Room class knows nothing of it.
//
//   ['as', 1, seed, startAt, ax, az, bx, bz]   alert: lane + seed of the bomb carpet (see shared/airstrike.js), first bomb at
//                                              room time startAt (s). Sent to each player once — on the alert, or when they join
//   ['as', 2, late]                            the first bomb is on its way down (late = 1: told to someone who joined after)
//   ['as', 3]                                  the last bomb has gone off: all clear
//   ['as', 4]                                  (to one player) it was the raid that killed you
// The blasts themselves are ordinary ['x', x, y, z, 2] explosion events.
import { AIRSTRIKE as A, AIR_WEAPON, makeLane, pickLane, planStrike } from '../shared/airstrike.js';
import { DOOR_HP, WINDOW_HP } from '../shared/config.js';
import { lerp } from '../shared/util.js';

// NF_AIRSTRIKE=<seconds>: raids that many seconds apart, the first one included (testing); NF_AIRSTRIKE=0 or off: no raids
// NF_AIRLANE=ax,az,bx,bz: every raid flies this lane instead of a random one (testing, screenshots)
const ENV = process.env.NF_AIRSTRIKE, FIXED = ENV !== undefined && Number(ENV) > 0 ? Number(ENV) : 0;
const ON = A.enabled && !(ENV !== undefined && !FIXED);
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const gap = (range) => FIXED || lerp(range[0], range[1], Math.random());
const LANE = (process.env.NF_AIRLANE || '').split(',').map(Number), fixedLane = LANE.length === 4 && LANE.every(Number.isFinite) ? makeLane(...LANE) : null;

export function tickAirstrike(room) {
  if (!ON) return;
  const now = room.time, st = (room.air ||= { next: now + gap(A.firstDelay), strike: null, count: 0 });
  let k = st.strike;
  if (!k) {
    if (now < st.next) return;
    const lane = fixedLane || pickLane(), seed = (Math.random() * 0x7fffffff) | 0, startAt = r2(now + A.warning);
    // (the lane goes out rounded, so the carpet is built from the rounded one here as well: the browser must get the same bombs)
    const ev = ['as', 1, seed, startAt, r1(lane.ax), r1(lane.az), r1(lane.bx), r1(lane.bz)];
    k = st.strike = { id: ++st.count, ev, startAt, phase: 1, next: 0, ...planStrike(seed, makeLane(ev[4], ev[5], ev[6], ev[7]), room.world.bases) };
    console.log(`[room ${room.code}] air raid #${k.id}: ${k.sorties.length} aircraft, ${k.bombs.length} bombs over ${k.duration.toFixed(0)} s, from ${ev[4]},${ev[5]} to ${ev[6]},${ev[7]} in ${A.warning} s`);
  }
  if (k.phase === 1 && now >= k.startAt) { k.phase = 2; room.events.push(['as', 2, 0]); }
  // everyone learns of a raid once: all of them on the tick of the alert, late arrivals when they turn up
  for (const p of room.players.values()) {
    if (p.airSeen === k.id) continue;
    p.airSeen = k.id; p.outbox.push(k.ev);
    if (k.phase === 2 && now > k.startAt + 0.2) p.outbox.push(['as', 2, 1]);
  }
  while (k.next < k.bombs.length && now >= k.startAt + k.bombs[k.next].t) blast(room, k.bombs[k.next++]);
  if (k.next >= k.bombs.length && now >= k.startAt + k.duration) {
    room.events.push(['as', 3]);
    st.strike = null; st.next = now + gap(A.interval);
  }
}

// One bomb. Unlike Room.explode() it has no owner and spares nobody: both teams, players and NPCs, tanks of either side.
function blast(room, b) {
  const w = room.world, top = w.raycast(b.x, 90, b.z, 0, -1, 0, 140);      // it goes off on whatever it meets first: a roof, the street
  const x = b.x, z = b.z, y = (top ? top.y : w.surfaceAt(x, z)) + 0.4;
  room.events.push(['x', r1(x), r1(y), r1(z), 2]);
  for (const s of room.list) {
    if (!s.alive || s.inTank >= 0) continue;
    const cy = s.y + 1.0, d = Math.hypot(s.x - x, cy - y, s.z - z);
    if (d >= A.radius) continue;
    let dmg = A.damage * Math.pow(1 - d / A.radius, 0.9);
    if (d > 2 && !w.los(x, y + 0.6, z, s.x, cy, s.z)) {
      if (s.y < w.surfaceAt(s.x, s.z) - 1.5) continue;       // crypt, cellar, tunnel: the best shelter there is
      dmg *= A.coverMult;                                     // a wall or a roof in between
    }
    if (room.shieldBlocks(s, x, z)) { dmg *= 0.35; room.events.push(['r', s.id, 0]); }
    const n = s.isPlayer ? s.outbox.length : 0;
    room.damageSoldier(s, dmg, null, AIR_WEAPON, false);
    if (!s.isPlayer) continue;
    const hurt = s.outbox[n];
    if (hurt && hurt[0] === 'd') { hurt[2] = r1(x); hurt[3] = r1(z); }      // the damage indicator points at the blast
    if (!s.alive) s.outbox.push(['as', 4]);
  }
  // shutters and doors go only now: the ones that were still shut have just shielded whoever stood behind them
  for (const g of w.windows) if (!g.broken && Math.hypot(g.x - x, g.y - y, g.z - z) < A.radius) room.hitWindow(g.i, WINDOW_HP, 0, 0, x, z, 1);
  for (const d of w.doors) if (!d.broken && Math.hypot(d.x - x, d.y - y, d.z - z) < A.radius * 0.6) room.hitDoor(d.i, DOOR_HP, 0, -0.3, x, z, 1);
  for (const t of room.tanks) {
    if (!t.alive) continue;
    const d = Math.hypot(t.x - x, t.z - z);
    if (d >= A.tankRadius) continue;
    const n = room.events.length, crew = t.driver >= 0 ? room.soldiers.get(t.driver) : null;
    room.damageTank(t, A.tankDamage * (1 - d / A.tankRadius), null);
    if (!t.alive && crew && !crew.alive) {                    // Room.damageTank files a crew death under 'cannon': it was the raid
      for (let i = n; i < room.events.length; i++) { const e = room.events[i]; if (e[0] === 'k' && e[2] === crew.id) e[3] = AIR_WEAPON; }
      if (crew.isPlayer) crew.outbox.push(['as', 4]);
    }
  }
}
