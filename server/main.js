// NOVA FRONT — game server. Serves the client and hosts the authoritative battle rooms.
//   node server/index.js            (PORT env var optional, default 8080)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { upgrade } from './ws.js';
import { Room } from './room.js';
import { Profiles } from './profiles.js';
import { createWorld } from '../shared/world.js';
import { getNav } from './nav.js';
import { tickAirstrike } from './airstrike.js';
import { tickHeroes, heroHttp } from './heroes.js';
import { novaServerAt, alreadyRunningText, portTakenText } from './probe.js';
import { TICK_RATE, MAX_PLAYERS, MAPS } from '../shared/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8080;
const MAX_ROOMS = 40;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

console.log('[server] generating battlefield…');
// warm-up + fail fast; every room then gets its own copy of the world, because doors and windows are per-room state
for (const map of Object.keys(MAPS)) {
  const nav = getNav(createWorld(undefined, map));   // the NPC navigation grid only depends on the map: built once here, shared by every room on it
  console.log(`[server] NPC navigation grid (${map}): ${nav.N} nodes, ${nav.vaults} vault links, ${(nav.buildMs / 1000).toFixed(1)} s`);
}
const profiles = new Profiles(path.join(ROOT, 'data', 'profiles.json'));
const rooms = new Map();

function sanitizeCode(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); }
function randomCode() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 4; i++) s += A[(Math.random() * A.length) | 0]; return rooms.has(s) ? randomCode() : s; }
function getRoom(code, map) {
  let r = rooms.get(code);
  if (!r) {
    if (rooms.size >= MAX_ROOMS) return null;
    map = MAPS[map] ? map : 'village';       // whoever opens the room picks the battlefield
    r = new Room(code, createWorld(undefined, map), profiles);
    rooms.set(code, r);
    console.log(`[room ${code}] created on ${map} (${rooms.size} rooms)`);
  }
  return r;
}
// Specific room if a code is given, otherwise the fullest room that still has space.
function matchRoom(code, map) {
  code = sanitizeCode(code);
  if (code) { const r = getRoom(code, map); return !r ? { err: '服务器房间数已达上限' } : r.full ? { err: `房间 ${code} 已满 (${MAX_PLAYERS}/${MAX_PLAYERS})` } : { room: r }; }
  let best = null;
  // quick match: the fullest open room on the map the player is looking at, else any open room, else a new one on that map
  for (const r of rooms.values()) if (!r.full && r.world.map === map && (!best || r.players.size > best.players.size)) best = r;
  if (!best) for (const r of rooms.values()) if (!r.full && r.players.size > 0 && (!best || r.players.size > best.players.size)) best = r;
  best = best || getRoom(randomCode(), map);
  return best ? { room: best } : { err: '服务器房间数已达上限' };
}

// ---------------------------------------------------------------- HTTP
function serveFile(res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': file.includes(`${path.sep}vendor${path.sep}`) ? 'public, max-age=86400' : file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=3600' : 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}
const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); res.end(); return; }
  if (url === '/api/rooms') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ max: MAX_PLAYERS, rooms: [...rooms.values()].map((r) => ({ code: r.code, players: r.players.size, kills: r.teamKills, map: r.world.map })) }));
    return;
  }
  if (heroHttp(req, res, url, profiles, rooms)) return;   // talents spent in the lobby (server/heroes.js)
  if (url === '/') url = '/index.html';
  const shared = url.startsWith('/shared/');
  const base = path.join(ROOT, shared ? 'shared' : 'client');
  const file = path.normalize(path.join(base, shared ? url.slice(7) : url));
  if (!file.startsWith(base + path.sep)) { res.writeHead(403); res.end(); return; }
  serveFile(res, file);
});

// ---------------------------------------------------------------- WebSocket
server.on('upgrade', (req, socket, head) => {
  if (!(req.url || '').startsWith('/ws')) { socket.destroy(); return; }
  const conn = upgrade(req, socket, head);
  if (!conn) return;
  let room = null, player = null;
  const joinTimer = setTimeout(() => { if (!player) conn.close(); }, 15000);
  conn.on('text', (raw) => {
    if (player) { room.onText(player, raw); return; }
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || m.t !== 'join') return;
    const res = matchRoom(m.room, m.map);
    if (res.err) { conn.sendText(JSON.stringify({ t: 'error', msg: res.err })); return; }
    room = res.room;
    player = room.addPlayer(conn, m);
    clearTimeout(joinTimer);
    console.log(`[room ${room.code}] + ${player.name} (${room.players.size}/${MAX_PLAYERS})`);
  });
  conn.on('binary', (buf) => { if (player) room.onBinary(player, buf); });
  conn.on('close', () => {
    clearTimeout(joinTimer);
    if (!player) return;
    room.removePlayer(player);
    console.log(`[room ${room.code}] - ${player.name} (${room.players.size}/${MAX_PLAYERS})`);
    player = null;
  });
});

// ---------------------------------------------------------------- main loop (fixed step)
const STEP = 1 / TICK_RATE;
let last = performance.now(), acc = 0, slowWarn = 0;
setInterval(() => {
  const now = performance.now();
  acc = Math.min(acc + (now - last) / 1000, 0.25);
  last = now;
  while (acc >= STEP) {
    acc -= STEP;
    for (const [code, r] of rooms) {
      if (!r.players.size) {
        if (Date.now() - r.emptySince > 60000) { rooms.delete(code); console.log(`[room ${code}] closed (empty)`); }
        continue; // empty rooms are frozen, not simulated
      }
      tickAirstrike(r);   // periodic air raid (server/airstrike.js)
      tickHeroes(r, STEP); // turrets, barriers, rage … (server/heroes.js)
      r.tick(STEP);
      // drop players that went silent (half-open sockets)
      for (const p of r.players.values()) if (Date.now() - p.lastMsgT > 30000) p.conn.close();
    }
  }
  const cost = performance.now() - now;
  if (cost > 40 && Date.now() - slowWarn > 5000) { slowWarn = Date.now(); console.warn(`[server] slow tick: ${cost.toFixed(1)} ms`); }
}, 1000 / TICK_RATE / 2);

server.listen(PORT, () => {
  console.log(`\n  异能前线 NOVA FRONT  —  server ready`);
  console.log(`  本机:    http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) console.log(`  局域网:  http://${i.address}:${PORT}`);
  console.log('');
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    // Usually our own server, started earlier and still running: say so instead of failing. Only a port held by
    // something else is an error (exit code 98 tells the supervisor not to wait for a fix).
    novaServerAt(PORT).then((ours) => {
      if (ours) console.log(alreadyRunningText(PORT)); else console.error(portTakenText(PORT));
      process.exit(ours ? 0 : 98);
    });
    return;
  }
  throw e;
});
process.on('message', (m) => { if (m === 'shutdown') { profiles.flush(); process.exit(0); } });   // asked by the supervisor (index.js)
process.on('SIGINT', () => { profiles.flush(); process.exit(0); });
process.on('SIGTERM', () => { profiles.flush(); process.exit(0); });
