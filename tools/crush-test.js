// Tank run-over test: one bot drives a tank into NPCs and into a second bot, and checks what the server does (server/crush.js).
//   NF_DEBUG=1 NF_PEACE=1 NF_AIRSTRIKE=0 PORT=8123 node server/main.js
//   node tools/crush-test.js ws://localhost:8123/ws [map]            (needs Node 22+ for the built-in WebSocket client)
// NF_DEBUG lets the second bot teleport in front of the tank; NF_PEACE keeps the NPCs from shooting while they are being measured.
import { decodeSnapshot, encodeInput } from '../shared/protocol.js';
import { createWorld } from '../shared/world.js';
import { FLAG, INFO, TANK, CRUSH, NPC_ID_BASE } from '../shared/config.js';

const url = process.argv[2] || 'ws://localhost:8080/ws', MAP = process.argv[3] || 'village';
const world = createWorld(undefined, MAP);
const ROOM = 'CR' + MAP.slice(0, 2).toUpperCase() + ((Math.random() * 900 + 100) | 0);      // a room of its own every run: the last run's tank is not where this one expects it
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };

function join(name) {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  const me = { ws, name, id: 0, team: 0, x: 0, y: 0, z: 0, yaw: 0, alive: false, snap: null, tanks: [], inTank: -1, tank: null, ev: [], hold: null };
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', room: ROOM, map: MAP, name, hero: 'vanguard' }));
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') { me.snap = decodeSnapshot(e.data); return; }
    const m = JSON.parse(e.data);
    if (m.t === 'welcome') { me.id = m.id; me.team = m.team; me.tanks = m.tanks; }
    else if (m.t === 'ev') for (const v of m.e) {
      if (v[0] === 'sp') { me.x = v[1]; me.y = v[2]; me.z = v[3]; me.alive = true; if (me.hold) { me.x = me.hold.x; me.z = me.hold.z; me.y = world.surfaceAt(me.x, me.z); } }
      else if (v[0] === 'tk') me.inTank = v[1];
      else if (v[0] === 'k' && v[2] === me.id) { me.alive = false; me.inTank = -1; }
      me.ev.push(v);
    }
  };
  me.timer = setInterval(() => {
    if (ws.readyState !== 1 || !me.alive) return;
    if (me.hopTo && me.tank) {                         // (moved here so that no report ever jumps more than the server's 30 m)
      const T = me.tank, dx = me.hopTo.x - T.x, dz = me.hopTo.z - T.z, d = Math.hypot(dx, dz), k = Math.min(1, 22 / (d || 1));
      T.x += dx * k; T.z += dz * k; T.y = world.surfaceAt(T.x, T.z);
      if (d < 0.01) me.hopTo = null;
    }
    if (me.inTank >= 0 && me.tank) ws.send(encodeInput({ flags: 0, x: me.tank.x, y: me.tank.y, z: me.tank.z, yaw: me.tank.yaw, pitch: 0 }, me.tank));
    else ws.send(encodeInput({ flags: 0, x: me.x, y: me.y, z: me.z, yaw: me.yaw, pitch: 0 }, null));
  }, 50);
  return me;
}

const D = join('Driver');
await sleep(0.6);
const V = join('Victim');
await sleep(1.2);
if (!D.id || !V.id || D.team === V.team) { console.log('could not join two sides', D.id, V.id, D.team, V.team); process.exit(1); }

const sold = (id) => D.snap.soldiers.find((s) => s.id === id);
const npcs = (team) => D.snap.soldiers.filter((s) => s.id >= NPC_ID_BASE && s.id < NPC_ID_BASE + 500 && s.flags & FLAG.ALIVE && (s.info & INFO.TEAM) === team);
const place = (o, x, z) => { o.x = x; o.z = z; o.y = world.surfaceAt(x, z); };

// ---- climb in
{
  const t = D.tanks.find((k) => k.team === D.team);
  place(D, t.home[0] + 1, t.home[1] + 1);
  await sleep(0.3);
  D.ws.send(JSON.stringify({ t: 'enter', id: t.id }));
  await sleep(0.4);
  const st = D.snap.tanks.find((k) => k.id === t.id);
  D.tank = { x: st.x, y: st.y, z: st.z, yaw: st.yaw, turretYaw: st.yaw, gunPitch: 0 };
  check('driver is in the tank', D.inTank === t.id, `tank ${D.inTank}`);
  if (D.inTank < 0) process.exit(1);
}

// The tank hops (under the server's 30 m limit per report) to a point, then stands long enough for its measured speed to drop to nothing.
async function hop(x, z, yaw) {
  D.hopTo = { x, z };
  while (D.hopTo) await sleep(0.05);
  if (yaw !== undefined) D.tank.yaw = D.tank.turretYaw = yaw;
  await sleep(0.7);
}
// Drive at `speed` m/s for `secs`: toward a moving target (a function returning {x,z} or null), or straight on along `yaw`.
async function drive(speed, secs, target, yaw, until, lock = 5.5) {
  const T = D.tank, t0 = performance.now();
  let locked = false;
  let last = t0, fx = yaw === undefined ? 0 : -Math.sin(yaw), fz = yaw === undefined ? 0 : -Math.cos(yaw);
  while (performance.now() - t0 < secs * 1000) {
    await sleep(0.02);
    const now = performance.now(), dt = (now - last) / 1000; last = now;
    const g = target && target();
    if (g && !locked) { const dx = g.x - T.x, dz = g.z - T.z, d = Math.hypot(dx, dz); fx = dx / d; fz = dz / d; if (d < lock) locked = true; }   // close in, then hold the heading
    T.x += fx * speed * dt; T.z += fz * speed * dt; T.y = world.surfaceAt(T.x, T.z);
    if (fx || fz) T.yaw = T.turretYaw = Math.atan2(-fx, -fz);                      // (fx, fz) is the way the bow points; a negative speed backs up
    if (until && until()) break;
  }
}
const mark = () => D.ev.length;
const since = (n, kind) => D.ev.slice(n).filter((e) => e[0] === kind);
// a spot `dist` metres from a soldier, on the side the tank is on, clear of walls
function standOff(s, dist) {
  const T = D.tank; let dx = T.x - s.x, dz = T.z - s.z; const d = Math.hypot(dx, dz) || 1;
  return { x: s.x + (dx / d) * dist, z: s.z + (dz / d) * dist };
}
const nearest = (list) => list.sort((a, b) => Math.hypot(a.x - D.tank.x, a.z - D.tank.z) - Math.hypot(b.x - D.tank.x, b.z - D.tank.z))[0];

// ---- 1. full speed into an enemy NPC
{
  const n = nearest(npcs(1 - D.team)), p = standOff(n, 16);
  await hop(p.x, p.z);
  const m = mark();
  await drive(TANK.maxSpeed, 4, () => sold(n.id), undefined, () => since(m, 'k').some((e) => e[2] === n.id));
  const k = since(m, 'k').find((e) => e[2] === n.id);
  check('full speed kills an enemy NPC, credited to the driver as "crush"', !!k && k[1] === D.id && k[3] === 'crush', JSON.stringify(k || since(m, 'h')));
  check('driver gets experience for it', since(m, 'xp').length > 0, JSON.stringify(since(m, 'xp')));
  await drive(0, 0.5);
}

// ---- 2. crawling into an enemy NPC: small hurts, shoved aside, alive
{
  const n = nearest(npcs(1 - D.team)), p = { x: n.x - Math.sin(n.yaw) * 12, z: n.z - Math.cos(n.yaw) * 12 };     // in its way: it is walking toward the tank
  await hop(p.x, p.z);
  const m = mark();
  await drive(2.5, 6, () => sold(n.id), undefined, null, 4.5);
  const hits = since(m, 'h').filter((e) => e[1] === n.id), s = sold(n.id), killed = since(m, 'k').some((e) => e[2] === n.id);
  const T = D.tank, lx = (s.x - T.x) * Math.cos(T.yaw) + (s.z - T.z) * -Math.sin(T.yaw), lz = (s.x - T.x) * -Math.sin(T.yaw) + (s.z - T.z) * -Math.cos(T.yaw);
  const inside = Math.abs(lx) < TANK.half[0] && Math.abs(lz) < TANK.half[2];
  check('2.5 m/s only bruises an enemy NPC', hits.length > 0 && hits.every((e) => e[2] > 0 && e[2] < 60), `hits ${JSON.stringify(hits.map((e) => e[2]))} killed ${killed} hp ${(s.hp * 100) | 0}%`);
  check('…and shoves it out from under the hull', !inside || killed, `NPC at ${lx.toFixed(1)}, ${lz.toFixed(1)} in the hull's frame (half ${TANK.half[0]} × ${TANK.half[2]})`);
  await drive(0, 0.5);
}

// ---- 3. full speed through a friendly NPC: unharmed, moved out of the way
{
  const n = nearest(npcs(D.team)), p = standOff(n, 14);
  await hop(p.x, p.z);
  const m = mark(), hp0 = sold(n.id).hp;
  let minIn = 9;
  await drive(TANK.maxSpeed, 2.6, () => sold(n.id), undefined, () => {
    const s = sold(n.id), T = D.tank, lx = (s.x - T.x) * Math.cos(T.yaw) + (s.z - T.z) * -Math.sin(T.yaw), lz = (s.x - T.x) * -Math.sin(T.yaw) + (s.z - T.z) * -Math.cos(T.yaw);
    if (Math.abs(lz) < TANK.half[2] - 0.8) minIn = Math.min(minIn, Math.abs(lx));
    return false;
  });
  const s = sold(n.id);
  check('own NPCs are never hurt', s.flags & FLAG.ALIVE && s.hp >= hp0 - 0.01 && !since(m, 'k').some((e) => e[2] === n.id), `hp ${(hp0 * 100) | 0}% → ${(s.hp * 100) | 0}%`);
  check('…but are pushed clear of the hull', minIn > TANK.half[0] - 0.6, `closest to the centre line while alongside: ${minIn === 9 ? 'never alongside' : minIn.toFixed(2) + ' m'}`);
  await drive(0, 0.5);
}

// ---- 4. the other player
V.hold = null;
async function setVictim(ahead, side = 0) {            // stand the victim `ahead` metres in front of the tank's centre, `side` to its right
  const T = D.tank, fx = -Math.sin(T.yaw), fz = -Math.cos(T.yaw), rx = Math.cos(T.yaw), rz = -Math.sin(T.yaw);
  V.hold = { x: T.x + fx * ahead + rx * side, z: T.z + fz * ahead + rz * side };
  for (let i = 0; i < 120 && !V.alive; i++) await sleep(0.1);
  place(V, V.hold.x, V.hold.z);
  await sleep(4.2);                                    // let the spawn protection run out
}
const openYaw = D.team === 0 ? -Math.PI / 2 : Math.PI / 2;     // down the main street, toward the other side
{
  const b = world.bases[D.team], sx = b.x * 0.55;
  await hop(sx, 0, openYaw);
  // 4a. standing still with the enemy against the bow: nothing
  await setVictim(TANK.half[2] - 0.3);
  let m = V.ev.length;
  await sleep(1.5);
  check('a standing tank hurts nobody', !V.ev.slice(m).some((e) => e[0] === 'd' || e[0] === 'k'), `victim hp ${V.snap.hp}/${V.snap.maxHp}`);
  // 4b. backing away from him: nothing
  m = V.ev.length;
  await drive(-TANK.reverseSpeed, 1.2, null, openYaw);
  check('backing away from an enemy hurts nobody', !V.ev.slice(m).some((e) => e[0] === 'd' || e[0] === 'k'), `victim hp ${V.snap.hp}/${V.snap.maxHp}`);
  await drive(0, 0.6);
  // 4c. brushing past at full speed, the enemy just beside the track
  await setVictim(14, TANK.half[0] + 0.75);
  m = V.ev.length;
  await drive(TANK.maxSpeed, 2.2, null, openYaw);
  check('driving past beside an enemy does not touch him', !V.ev.slice(m).some((e) => e[0] === 'd' || e[0] === 'k'), `victim hp ${V.snap.hp}/${V.snap.maxHp}`);
  await drive(0, 0.6);
  // 4d. crawling into him
  await setVictim(7);
  m = V.ev.length; let dm = mark();
  await drive(2.5, 2.6, null, openYaw);
  let hurts = V.ev.slice(m).filter((e) => e[0] === 'd').map((e) => e[1]);
  check('2.5 m/s bruises an enemy player', hurts.length >= 1 && hurts.every((d) => d < 60) && V.alive, `hurts ${JSON.stringify(hurts)} hp ${V.snap.hp}/${V.snap.maxHp}; driver hit marks ${since(dm, 'h').length}`);
  await drive(0, 0.6);
  // 4e. half speed
  await setVictim(12);
  m = V.ev.length;
  await drive(5.5, 3, null, openYaw);
  hurts = V.ev.slice(m).filter((e) => e[0] === 'd').map((e) => e[1]);
  console.log(`      5.5 m/s into a 250 hp player: hurts ${JSON.stringify(hurts)}, alive ${V.alive}`);
  await drive(0, 0.6);
  // 4f. full speed
  await setVictim(16);
  m = V.ev.length; dm = mark();
  await drive(TANK.maxSpeed, 2.4, null, openYaw, () => !V.alive);
  const k = V.ev.slice(m).find((e) => e[0] === 'k' && e[2] === V.id);
  check('full speed kills an enemy player, credited to the driver as "crush"', !!k && k[1] === D.id && k[3] === 'crush', JSON.stringify(k || V.ev.slice(m).filter((e) => e[0] === 'd')));
  await drive(0, 0.3);
}

console.log(`\n${results.filter(Boolean).length}/${results.length} passed   (CRUSH ${JSON.stringify(CRUSH)})`);
clearInterval(D.timer); clearInterval(V.timer); D.ws.close(); V.ws.close();
setTimeout(() => process.exit(results.every(Boolean) ? 0 : 1), 300);
