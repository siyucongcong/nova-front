// Headless test of the six heroes' server side: one bot per hero joins, stays glued to the nearest enemy and runs through
// every weapon and ability; at the end the events that must have come back are checked.
//   NF_DEBUG=1 NF_AIRSTRIKE=0 PORT=8093 node server/main.js      (NF_DEBUG: the bots teleport and reset their cooldowns)
//   node tools/hero-test.js [ws://localhost:8093/ws] [seconds] [map]
import { decodeSnapshot, encodeInput } from '../shared/protocol.js';
import { createWorld } from '../shared/world.js';
import { FLAG, INFO, HEROES, TALENTS } from '../shared/config.js';
import { HERO_ORDER, KIND_HERO, INFO_KIND_SHIFT, INFO_ALT } from '../shared/heroes.js';

const url = process.argv[2] || 'ws://localhost:8093/ws', SECONDS = Number(process.argv[3]) || 60;     // (a shorter run can miss a knife hit or the dagger jump: the targets keep moving)
const http = url.replace(/^ws/, 'http').replace(/\/ws$/, '');
const MAP = process.argv[4] || 'village';
const world = createWorld(undefined, MAP);
const seen = {}, fails = [];
const note = (hero, what) => { (seen[hero] ||= {})[what] = ((seen[hero] || {})[what] || 0) + 1; };

function bot(hero, i) {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  const me = { hero, id: 0, team: 0, x: 0, y: 0, z: 0, yaw: 0, alive: false, snap: null, dmg: 0, kills: 0, rage: 0, tick: 0, token: null };
  const send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  ws.onopen = () => send({ t: 'join', room: MAP === 'village' ? 'HERO' : 'HERO' + MAP.slice(0, 4).toUpperCase(), map: MAP, name: hero, hero });
  ws.onerror = (e) => fails.push(`${hero}: socket error ${e.message || e.type}`);
  ws.onmessage = (ev) => {
    if (typeof ev.data !== 'string') { me.snap = decodeSnapshot(ev.data); return; }
    const m = JSON.parse(ev.data);
    if (m.t === 'welcome') {
      me.id = m.id; me.team = m.team; me.token = m.token;
      if (m.profile.hero !== hero) fails.push(`${hero}: welcome says ${m.profile.hero}`);
    } else if (m.t === 'roster') {
      const r = m.players.find((p) => p.id === me.id);
      if (r && r.h !== me.hero) fails.push(`${hero}: roster says ${r.h}`);
    } else if (m.t === 'profile') me.profile = m.profile;
    else if (m.t === 'ev') for (const e of m.e) {
      if (e[0] === 'sp') { me.x = e[1]; me.y = e[2]; me.z = e[3]; me.alive = true; }
      else if (e[0] === 'k') { if (e[2] === me.id) me.alive = false; if (e[1] === me.id) { me.kills++; note(me.hero, 'kill:' + e[3]); } }
      else if (e[0] === 'h') { me.dmg += e[2]; note(me.hero, e[1] < 0 ? 'tankhit' : 'hit'); }
      else if (e[0] === 'hr') me.rage = e[1];
      else if (e[0] === 'hs' && e[1] === me.id) note(me.hero, 'hs' + e[2]);
      else if (e[0] === 'hs' && e[1] >= 2000) note('devices', 'turret shot');
      else if (e[0] === 'ha' && e[1] === me.id) note(me.hero, 'ha:' + e[2] + (e[2] === 'beast' || e[2] === 'cloak' || e[2] === 'droneend' ? e[3] : ''));
      else if (e[0] === 'hw' || e[0] === 'hb') note('devices', e[0] + (e[0] === 'hb' && e[2] < 0 ? ' gone' : ''));
      else if (e[0] === 'hz') { note(me.hero, 'hz:' + e[1]); if (e[1] === 'hero' && !e[3]) me.hero = e[2]; }
      else if (e[0] === 'hc') note(me.hero, 'hc:' + e[1]);
      else if (e[0] === 'kn' && e[1] === me.id) note(me.hero, 'kn' + e[2]);
    }
  };
  const timer = setInterval(() => {
    if (ws.readyState !== 1 || !me.snap) return;
    const T = ++me.tick, s = me.snap;
    if (!me.alive) return;
    // nearest living enemy soldier (an NPC), nearest enemy tank
    let foe = null, bd = 1e9, kinds = {};
    for (const e of s.soldiers) {
      const kind = (e.info >> INFO_KIND_SHIFT) & 7;
      if (e.id === me.id && KIND_HERO[kind] !== me.hero && T > 40) fails.push(`${me.hero}: snapshot kind ${kind}`);
      if (e.id === me.id && e.info & INFO_ALT) note(me.hero, 'alt');
      if (kind >= 6 && e.flags & FLAG.ALIVE) kinds[kind] = (kinds[kind] || 0) + 1;
      if (!(e.flags & FLAG.ALIVE) || (e.info & INFO.TEAM) === me.team || e.id < 1000 || e.id >= 2000 || e.flags & FLAG.PROTECTED) continue;
      const d = Math.hypot(e.x - me.x, e.z - me.z);
      if (d < bd) { bd = d; foe = e; }
    }
    if (kinds[6]) note('devices', 'turret in snapshot');
    if (kinds[7]) note('devices', 'drone in snapshot');
    if (!foe) return;
    // stand 5 m from him, on his far side from his muzzle if possible
    if (bd > 7 || T % 60 === 0) { me.x = foe.x + Math.sin(foe.yaw) * 5; me.z = foe.z + Math.cos(foe.yaw) * 5; me.y = world.groundAt(me.x, me.z, foe.y + 1, 0.6); }
    me.yaw = Math.atan2(-(foe.x - me.x), -(foe.z - me.z));
    ws.send(encodeInput({ flags: me.hero === 'falcon' ? 8 : 0, x: me.x, y: me.y, z: me.z, yaw: me.yaw, pitch: 0 }, null));
    const at = [foe.x, foe.y + 1.2, foe.z], k = T % 80;
    if (T % 80 === 1) send({ t: 'hdbg', cd: 1, ...(me.hero === 'ravager' ? { rage: 100 } : {}) });
    switch (me.hero) {
      case 'falcon':
        if (k === 3) send({ t: 'ha', a: 'scope', z: 8 });
        if (k === 5) send({ t: 'ha', a: 'beacon', x: foe.x, y: foe.y, z: foe.z });
        if (k === 8) send({ t: 'ha', a: 'grapple', x: me.x + 3, y: me.y + 4, z: me.z });
        if (k === 10) send({ t: 'hf', e: at, h: [[foe.id, 1]] });
        if (k === 40) send({ t: 'ha', a: 'pierce' });
        if (k === 45) send({ t: 'hf', e: at, h: [[foe.id, 0]], p: 1, tk: 0 });
        break;
      case 'ravager':
        if (k === 4) send({ t: 'hf', e: at, h: [[foe.id, 0, 6], [foe.id, 2, 3]] });
        if (k === 8) send({ t: 'ha', a: 'roar' });
        if (k === 12) { send({ t: 'ha', a: 'pounce' }); }
        if (k === 16) send({ t: 'ha', a: 'land' });
        if (k === 20) send({ t: 'ha', a: 'beast' });
        if (k > 22 && k < 60 && k % 11 === 0) send({ t: 'ha', a: 'claw', h: [foe.id], k: [0, 1, 2, 3] });
        if (k === 50) send({ t: 'ha', a: 'bslam' });
        if (k === 70) send({ t: 'ha', a: 'beast' });
        break;
      case 'vulcan':
        if (k === 3) send({ t: 'ha', a: 'spin', on: 1 });
        if (k > 5 && k < 30) send({ t: 'hf', e: at, h: [[foe.id, 0]] });
        if (k === 30) send({ t: 'ha', a: 'spin', on: 0 });
        if (k === 32) send({ t: 'ha', a: 'rocket', o: [me.x, me.y + 1.5, me.z], d: [foe.x - me.x, 0, foe.z - me.z] });
        if (k === 36) send({ t: 'ha', a: 'rhit', x: foe.x, y: foe.y + 1, z: foe.z });
        if (k === 40) send({ t: 'ha', a: 'barrier', x: me.x - Math.sin(me.yaw) * 2, y: me.y, z: me.z - Math.cos(me.yaw) * 2, yaw: me.yaw });
        if (k === 50) send({ t: 'ha', a: 'barrage', s: [foe.id], k: [], x: foe.x, y: foe.y, z: foe.z });
        break;
      case 'forge':
        if (k === 3) send({ t: 'ha', a: 'turret', x: me.x + 1, y: me.y, z: me.z + 1, yaw: me.yaw });
        if (k > 5 && k < 20) send({ t: 'hf', e: at, h: [[foe.id, 0]] });
        if (k === 22) send({ t: 'ha', a: 'emp', x: foe.x, y: foe.y, z: foe.z });
        if (k === 30) send({ t: 'ha', a: 'drone' });
        if (k > 31 && k < 44) send({ t: 'hd', x: me.x + (foe.x - me.x) * ((k - 31) / 12), y: me.y + 1.7, z: me.z + (foe.z - me.z) * ((k - 31) / 12), yaw: me.yaw, pitch: 0 });
        if (k === 44) send({ t: 'ha', a: 'boom' });
        if (k === 55) send({ t: 'k', h: [foe.id], r: ['d', 2000] });
        break;
      case 'phantom':
        if (k === 3) send({ t: 'ha', a: 'cloak' });
        if (k === 12) send({ t: 'hf', e: at, h: [[foe.id, 1]] });
        if (k === 20) send({ t: 'ha', a: 'blink', x: me.x + 2, y: me.y, z: me.z });
        if (k === 30) send({ t: 'ha', a: 'mark', id: foe.id });
        if (k === 40) send({ t: 'ha', a: 'markgo', x: foe.x + Math.sin(foe.yaw), y: foe.y, z: foe.z + Math.cos(foe.yaw) });
        if (k === 50 || k === 62) send({ t: 'k', h: [foe.id] });
        break;
      case 'vanguard':
        if (k % 3 === 0) send({ t: 'f', e: at, h: [foe.id, 0], w: 0 });
        if (k === 20) send({ t: 'ab', a: 'dash' });
        if (k === 30) send({ t: 'k', h: [foe.id] });
        break;
    }
  }, 50);
  return { ws, me, timer, send };
}

const post = async (path, body) => (await fetch(http + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();

const bots = HERO_ORDER.map(bot);
setTimeout(async () => {
  // the lobby's talent endpoints, with the first bot's own profile
  const b = bots[1], tok = b.me.token;
  try {
    const anon = await post('/api/profile', {});
    if (anon.token !== null || Object.keys(anon.heroes).length !== HERO_ORDER.length) fails.push('http: anonymous profile');
    const mine = await post('/api/profile', { token: tok });
    if (mine.token !== tok) fails.push('http: own profile not found');
    const lv = mine.heroes.falcon.level, node = TALENTS.falcon[0].id;
    const learn = await post('/api/talent', { token: tok, hero: 'falcon', node });
    if (learn.ok !== lv > 1) fails.push(`http: talent learn ok=${learn.ok} at level ${lv}`);
    const bad = await post('/api/talent', { token: tok, hero: 'falcon', node: 'nope' });
    if (bad.ok) fails.push('http: unknown talent accepted');
    const re = await post('/api/respec', { token: tok, hero: 'falcon' });
    if (!re.ok || Object.keys(re.heroes.falcon.talents).length) fails.push('http: respec');
    console.log(`http ok (falcon level ${lv}, points ${re.heroes.falcon.points})`);
  } catch (e) { fails.push('http: ' + e.message); }
  // change of hero: the Vanguard bot asks for the Phantom
  bots[0].send({ t: 'hero', id: 'phantom' });
}, (SECONDS - 8) * 1000);

setTimeout(() => {
  for (const b of bots) { clearInterval(b.timer); b.ws.close(); }
  for (const h of [...HERO_ORDER, 'devices']) console.log(h.padEnd(9), JSON.stringify(seen[h] || {}));
  console.log('damage dealt:', bots.map((b) => `${b.me.hero} ${b.me.dmg}`).join(', '));
  const need = {
    falcon: ['hs1', 'hs6', 'ha:beacon', 'ha:grapple', 'ha:pierce', 'hit', 'alt'],
    ravager: ['hs2', 'ha:roar', 'ha:pounce', 'ha:land', 'ha:beast1', 'ha:beast0', 'ha:claw', 'ha:bslam', 'hit', 'alt'],
    vulcan: ['hs3', 'ha:rocket', 'ha:barrage', 'hit', 'alt'],
    forge: ['hs4', 'ha:turret', 'ha:emp', 'ha:empx', 'ha:drone', 'ha:droneend1', 'hit', 'kn1'],
    phantom: ['hs5', 'ha:cloak1', 'ha:cloak0', 'ha:blink', 'ha:mark', 'ha:markgo', 'kn1', 'hit', 'alt'],
    devices: ['hw', 'turret in snapshot', 'drone in snapshot', 'turret shot'],
  };
  for (const h in need) for (const k of need[h]) if (!(seen[h] || {})[k]) fails.push(`${h}: never saw ${k}`);
  if (bots[0].me.hero !== 'phantom' && !(seen.vanguard || {})['hz:hero']) fails.push('vanguard: change of hero not acknowledged');
  console.log(fails.length ? 'FAILED\n  ' + [...new Set(fails)].join('\n  ') : 'ALL GOOD');
  setTimeout(() => process.exit(fails.length ? 1 : 0), 300);
}, SECONDS * 1000);
