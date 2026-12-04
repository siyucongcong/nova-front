// Headless smoke test: connects bot players to a running server and exercises the protocol.
//   node tools/bot-test.js [url] [bots] [seconds] [map]        (needs Node 22+ for the built-in WebSocket client)
import { decodeSnapshot, encodeInput } from '../shared/protocol.js';
import { createWorld } from '../shared/world.js';
import { FLAG, INFO } from '../shared/config.js';

const url = process.argv[2] || 'ws://localhost:8080/ws';
const BOTS = Number(process.argv[3]) || 3, SECONDS = Number(process.argv[4]) || 20;
const MAP = process.argv[5] || 'village';
const world = createWorld(undefined, MAP);
const stats = { snaps: 0, bytes: 0, events: {}, kills: 0, deaths: 0, xp: 0, errors: 0 };

function bot(i) {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  const me = { id: 0, team: 0, x: 0, y: 0, z: 0, yaw: 0, alive: false, snap: null, shield: false, tank: null };
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', room: MAP === 'village' ? 'TEST' : 'TEST' + MAP.slice(0, 4).toUpperCase(), map: MAP, name: 'Bot' + i, hero: 'vanguard' }));
  ws.onerror = (e) => { stats.errors++; console.error('ws error', e.message || e.type); };
  ws.onmessage = (ev) => {
    if (typeof ev.data !== 'string') {
      stats.snaps++; stats.bytes += ev.data.byteLength;
      me.snap = decodeSnapshot(ev.data);
      return;
    }
    stats.bytes += ev.data.length;
    const m = JSON.parse(ev.data);
    if (m.t === 'welcome') { me.id = m.id; me.team = m.team; console.log(`bot${i} joined room ${m.room} team ${m.team} id ${m.id} lvl ${m.profile.level}`); }
    else if (m.t === 'error') console.log('server error:', m.msg);
    else if (m.t === 'ev') for (const e of m.e) {
      stats.events[e[0]] = (stats.events[e[0]] || 0) + 1;
      if (e[0] === 'sp') { me.x = e[1]; me.y = e[2]; me.z = e[3]; me.yaw = e[4]; me.alive = true; }
      if (e[0] === 'k' && e[2] === me.id) { me.alive = false; stats.deaths++; }
      if (e[0] === 'k' && e[1] === me.id) stats.kills++;
      if (e[0] === 'xp') stats.xp += e[1];
    }
    else if (m.t === 'profile' && i === 0) me.profile = m.profile;
  };
  let tick = 0;
  const timer = setInterval(() => {
    if (ws.readyState !== 1 || !me.alive || !me.snap) return;
    tick++;
    // run toward the enemy base, raise the shield every few seconds, shoot the nearest visible enemy
    const dir = me.team === 0 ? 1 : -1;
    me.x += dir * 7 * 0.05; me.z += Math.sin(tick / 40 + i) * 0.1;
    world.collide(me, 0.35, 1.8, 0.5);
    me.y = world.groundAt(me.x, me.z, me.y, 0.6);
    me.shield = i === 1 && tick % 120 < 60;
    let best = null, bd = 120;
    for (const s of me.snap.soldiers) {
      if (!(s.flags & FLAG.ALIVE) || (s.info & INFO.TEAM) === me.team || s.id === me.id) continue;
      const d = Math.hypot(s.x - me.x, s.z - me.z);
      if (d < bd && world.los(me.x, me.y + 1.6, me.z, s.x, s.y + 1.2, s.z)) { bd = d; best = s; }
    }
    if (best) me.yaw = Math.atan2(-(best.x - me.x), -(best.z - me.z));
    ws.send(encodeInput({ flags: me.shield ? 4 : 0, x: me.x, y: me.y, z: me.z, yaw: me.yaw, pitch: 0 }, null));
    if (best && !me.shield && tick % 2 === 0) ws.send(JSON.stringify({ t: 'f', e: [best.x, best.y + 1.2, best.z], h: [best.id, Math.random() < 0.2 ? 1 : 0], w: 0 }));
    if (i === 0 && tick % 100 === 50) { ws.send(JSON.stringify({ t: 'ab', a: 'jump' })); ws.send(JSON.stringify({ t: 'ab', a: 'dash' })); }
    if (i === 0 && tick % 200 === 199) ws.send(JSON.stringify({ t: 'talent', node: 'as_dmg' }));
  }, 50);
  return { ws, me, timer };
}

const bots = [];
for (let i = 0; i < BOTS; i++) bots.push(bot(i));
const report = setInterval(() => {
  const s = bots[0].me.snap;
  if (!s) return;
  const alive = [0, 0], xs = [[], []];
  for (const e of s.soldiers) if (e.id >= 1000 && e.flags & FLAG.ALIVE) { const t = e.info & 1; alive[t]++; xs[t].push(e.x); }
  const avg = (a) => (a.length ? (a.reduce((p, c) => p + c, 0) / a.length).toFixed(0) : '-');
  console.log(`t=${(s.time / 1000).toFixed(0)}s npc alive ${alive} | front x: blue ${avg(xs[0])} red ${avg(xs[1])} | bot0 hp ${s.hp}/${s.maxHp} shield ${s.shield} | kills ${stats.kills} deaths ${stats.deaths} xp ${stats.xp}`);
}, 4000);
setTimeout(() => {
  clearInterval(report);
  for (const b of bots) { clearInterval(b.timer); b.ws.close(); }
  const kb = (stats.bytes / 1024 / SECONDS / BOTS).toFixed(1);
  console.log('events:', stats.events);
  console.log(`snapshots ${stats.snaps} (${(stats.snaps / SECONDS / BOTS).toFixed(1)}/s per bot), ${kb} KB/s per bot, errors ${stats.errors}`);
  console.log('bot0 profile:', bots[0].me.profile);
  setTimeout(() => process.exit(stats.errors ? 1 : 0), 300);
}, SECONDS * 1000);
