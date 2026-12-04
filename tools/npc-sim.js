// Headless NPC check: runs one room without any players, faster than real time, and reports what the infantry got up to —
// how often they went into buildings, up the bell tower, through the tunnel, vaulted, broke doors, got stuck, and what the AI
// costs per tick.   node tools/npc-sim.js [minutes of game time] [map]      (NF_PEACE=1: no fighting, routes only)
import { createWorld } from '../shared/world.js';
import { Room } from '../server/room.js';
import { npcStats } from '../server/npc.js';
import { TICK_RATE } from '../shared/config.js';

const MIN = Number(process.argv[2]) || 5;
const world = createWorld(undefined, process.argv[3] || 'village');
const profiles = { get: () => ({}), dirty: false };
const t0 = Date.now();
const room = new Room('SIM', world, profiles);
console.log(`room + nav ready in ${Date.now() - t0} ms (nav ${room.nav.buildMs} ms, ${room.nav.N} nodes, ${room.nav.pois.length} places to hold)`);
const YV = 1.2, dt = 1 / TICK_RATE, ticks = MIN * 60 * TICK_RATE;
const seen = { tower: new Set(), tunnel: new Set(), upper: new Set(), indoor: new Set() };
const inBuilding = (x, z) => world.buildings.some((b) => { if (b.kind === 'shed' || b.kind === 'mill') return false; const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z; return Math.abs(dx * c - dz * s) < b.w / 2 - 0.3 && Math.abs(dx * s + dz * c) < b.d / 2 - 0.3; });
let stillAt = '', worst = 0, total = 0, indoorTicks = 0, aliveTicks = 0, deaths = 0, maxStill = 0;
const still = new Map();
const origKill = room.killSoldier.bind(room);
room.killSoldier = (...a) => { deaths++; return origKill(...a); };
for (let k = 0; k < ticks; k++) {
  const s = performance.now();
  room.tick(dt);
  const e = performance.now() - s; total += e; worst = Math.max(worst, e);
  if (e > 15 && process.env.NF_NAVDBG) console.log(`slow tick ${k}: ${e.toFixed(1)} ms`);
  for (const n of room.npcs) {
    if (!n.alive) continue;
    if (Number(process.env.NF_TRACE) === n.id && k % 10 === 0) { const p = n.ai.path, q = p && p.wps[p.i]; console.log(`trace t=${(k * dt).toFixed(1)} ${n.x.toFixed(1)},${n.y.toFixed(1)},${n.z.toFixed(1)} mode ${n.ai.mode} wp ${n.ai.wp} key ${n.ai.pathKey} next ${q ? [q.x.toFixed(1), q.y.toFixed(1), q.z.toFixed(1), q.type, q.door, q.win].join(',') : '-'} ${p ? p.i + '/' + p.wps.length : ''} poi ${n.ai.poi}`); }
    aliveTicks++;
    const tag = `${n.id}:${n.respawnAt}`;
    if (n.y > YV + 9) seen.tower.add(tag);
    if (n.y < YV - 1.5) seen.tunnel.add(tag);
    if (n.y > YV + 2.5 && n.y < YV + 5) seen.upper.add(tag);
    if (inBuilding(n.x, n.z)) { seen.indoor.add(tag); indoorTicks++; }
    const st = still.get(n.id) || { x: n.x, z: n.z, t: 0 };
    if (Math.hypot(st.x - n.x, st.z - n.z) < 0.5) st.t += dt; else { st.x = n.x; st.z = n.z; st.t = 0; }
    still.set(n.id, st);
    if (n.ai.mode === 'route' && !n.ai.target && st.t > maxStill) { maxStill = st.t; stillAt = `${n.id} at ${n.x.toFixed(1)},${n.y.toFixed(1)},${n.z.toFixed(1)} lane ${n.ai.lane} wp ${n.ai.wp}`; }
    // routes only: recycle soldiers that reached the far camp so more of them walk through the village
    if (process.env.NF_PEACE && n.ai.wp >= world.lanes[n.ai.lane].length) room.killSoldier(n, null, 'sim', false);
  }
  if (k % (TICK_RATE * 60) === 0 && k) console.log(`  t=${k / TICK_RATE}s`, JSON.stringify(npcStats));
}
console.log(`\n${MIN} min of game time in ${((Date.now() - t0) / 1000).toFixed(1)} s; AI+sim per tick avg ${(total / ticks).toFixed(2)} ms, worst ${worst.toFixed(1)} ms`);
console.log('stats', JSON.stringify(npcStats), 'deaths', deaths);
console.log(`NPC lives that reached: belfry ${seen.tower.size}, tunnel/cellar/crypt ${seen.tunnel.size}, inn upper floor ${seen.upper.size}, inside a building ${seen.indoor.size}; share of time indoors ${(100 * indoorTicks / aliveTicks).toFixed(1)}%`);
console.log(`longest an idle advancing NPC stood still: ${maxStill.toFixed(1)} s (${stillAt}); doors broken ${world.doors.filter((d) => d.broken).length}/${world.doors.length}, windows broken ${world.windows.filter((g) => g.broken).length}/${world.windows.length}`);
