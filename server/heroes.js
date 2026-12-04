// Server side of the five heroes that joined the Vanguard (data: shared/heroes.js): their weapons, abilities, deployables.
// The Room class only knows a handful of hooks into this file — every one of them is a single line there:
//
//   heroSpawn(room, p)                   top of Room.spawnPlayer     a (re)spawn; also where a change of hero takes effect
//   heroLeave(room, p)                   Room.removePlayer           take the player's turrets and drone with him
//   heroText(room, p, m, now)            top of Room.onText          messages of the new heroes; true = handled
//   heroBlocks(room, a, t, dmg, w)       Room.shootSoldier           a round stopped by an energy barrier
//   heroDamage(room, t, dmg, a, w, hs)   Room.damageSoldier          damage reduction, rage, "undying"; returns the damage
//   heroKill(room, v, a, w, hs)          top of Room.killSoldier     deployables die here; returns who gets the kill
//   heroTankDamage(room, t, dmg, a)      Room.damageTank
//   heroBlastBlocked(room, x, y, z, s, team)   Room.explode          a blast stopped by an energy barrier
//   heroUnseen(room, n, e, d)            npc.js think()              cloak and camouflage against NPC eyes
//   tickHeroes(room, dt)                 main loop, before Room.tick
//   heroHttp(req, res, url, profiles, rooms)   main.js               talent points spent in the lobby, outside any battle
//
// Like the rest of the game, hits are detected by the shooter's browser; the server checks rhythm, reach and cooldowns.
//
// client -> server
//   {t:'hf', e:[x,y,z], h:[[id,zone,n],…], p:1, tk, b, d,du, g,gu}   one trigger pull of a hero weapon (p: piercing round)
//   {t:'ha', a:'<ability>', …}                                        an ability (see ability() below)
//   {t:'hero', id}                                                    play this hero from the next spawn on
//   {t:'hd', x,y,z,yaw,pitch}                                         where the Forge's drone is
// server -> everyone
//   ['hs', shooter, SHOT code, x, y, z]            a hero weapon (or a turret) fired; x,y,z = where the round ended
//   ['ha', player, '<what>', …]                    an ability went off (effects, sounds)
//   ['hw', id, team, x, y, z, yaw, w, h, seconds]  an energy barrier went up;  ['hb', id, hp %]  it took a hit (-1: gone)
// server -> one player
//   ['hr', rage]   ['hc', ability, seconds or charges]   ['hz', 'hero' | 'silence' | 'slow' | 'push' | 'drone', …]
import { HEROES, WEAPONS, KNIFE, DOOR_HP, WINDOW_HP, TANK, xpForLevel } from '../shared/config.js';
import { HERO_ORDER, KIND, INFO_KIND_SHIFT, INFO_ALT, DEVICE_ID_BASE, SHOT, HERO_MELEE, RAGE, BLASTS, NO_BARRIER, barrierCross } from '../shared/heroes.js';
import { BOUND_X, BOUND_Z } from '../shared/world.js';
import { clamp, lerp, wrapAngle } from '../shared/util.js';
import { validHero } from './profiles.js';

const DEBUG = !!process.env.NF_DEBUG;
const SLACK = 0.5;                       // seconds a cooldown may be early (the browser keeps its own clock)
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const fin = (...a) => a.every(Number.isFinite);
const fin3 = (a) => Array.isArray(a) && a.length >= 3 && fin(a[0], a[1], a[2]);
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const ids = (a, max) => (Array.isArray(a) ? a.slice(0, max).map((v) => v | 0) : []);
const here = (room, p) => !!p && room.players.get(p.id) === p;
const state = (room) => (room.hx ||= { barriers: [], beacons: [], pending: [], devs: [], nextDev: 0, nextBarrier: 1 });
const cloaked = (e, now) => !!e.h && e.h.cloakUntil > now;

// ------------------------------------------------------------------ per-player state
function fresh(p, prev) {
  const st = p.stats;
  return {
    cd: {}, silenceUntil: 0,
    // ravager
    rage: prev ? Math.floor(prev.rage * 0.5) : 0, rageSent: -1, rageT: 0, fightT: -99, beast: false, undyingUsed: false, drUntil: 0, pounceT: -99, clawT: -99, clawN: 0,
    // falcon
    pierceUntil: 0, pierceLeft: 0, camo: false, zoom: 0,
    // vulcan
    spin: false, rockets: { n: st.rocketCharges | 0, next: 0 }, shots: [], barrier: null,
    // forge
    turrets: prev ? prev.turrets : [], drone: null, swarmUntil: 0,
    // phantom
    cloakUntil: 0, ambushUntil: 0, blinks: { n: st.blinkCharges | 0, next: 0 }, mark: null, backstab: false,
  };
}
function use(p, key, cd, now) {
  const c = p.h.cd;
  if (now < (c[key] || 0) - SLACK) return false;
  c[key] = now + Math.max(0.5, cd);
  return true;
}
function refill(c, max, cd, now) {
  while (c.next && c.n < max && now >= c.next) { c.n++; c.next = c.n < max ? c.next + cd : 0; }
  if (c.n >= max) c.next = 0;
}
function spend(c, max, cd, now) {
  refill(c, max, cd, now + SLACK);
  if (c.n <= 0) return false;
  c.n--;
  if (!c.next) c.next = now + cd;
  return true;
}
function addRage(p, v, now) {
  const h = p.h;
  h.rage = Math.min(p.stats.rageMax, h.rage + v * p.stats.rageGain);
  h.fightT = now;
}

// ------------------------------------------------------------------ spawn, leave, change of hero
export function heroSpawn(room, p) {
  const X = state(room), now = room.time, first = !p.h;
  let changed = false;
  if (p.h) dropGear(room, p, false);
  if (p.nextHero && p.nextHero !== p.hero) {
    dropGear(room, p, true);
    p.hero = p.nextHero; changed = true;
    room.recalcStats(p);
  }
  p.nextHero = null;
  p.maxHp = p.stats.maxHp;
  p.h = fresh(p, changed ? null : p.h);
  p.kindBits = KIND[p.hero] << INFO_KIND_SHIFT;
  p.quiet = p.hero === 'phantom';                 // suppressed pistols: NPCs do not turn to the sound
  if (changed) { room.sendProfile(p); room.rosterT = 0; }
  if (!first) p.outbox.push(['hz', 'hero', p.hero, 0]);
  else {
    // what is standing on the battlefield already
    for (const b of X.barriers) p.outbox.push(['hw', b.id, b.team, r1(b.x), r1(b.y), r1(b.z), r2(b.yaw), b.w, b.h, r1(b.until - now)], ['hb', b.id, Math.round((b.hp / b.maxHp) * 100)]);
    for (const k of X.beacons) p.outbox.push(['ha', k.owner.id, 'beacon', r1(k.x), r1(k.y), r1(k.z), k.r, r1(k.until - now), k.team]);
  }
}

export function heroLeave(room, p) {
  if (!p.h) return;
  dropGear(room, p, true);
  const X = state(room);
  X.beacons = X.beacons.filter((k) => k.owner !== p);
}

// the drone always goes; the turrets only when the player changes hero or leaves
function dropGear(room, p, all) {
  const h = p.h;
  if (!h) return;
  if (h.drone) endDrone(room, p, 0);
  if (h.beast) beastOff(room, p);
  if (h.cloakUntil) uncloak(room, p, room.time, false);
  h.mark = null; h.spin = false; h.pierceLeft = 0; h.camo = false;
  if (all) { for (const d of [...h.turrets]) removeDevice(room, d, true); h.turrets = []; }
}

function switchHero(room, p, id, now) {
  if (typeof id !== 'string' || validHero(id) !== id) return;
  if (now - (p.heroAskT ?? -9) < 1) return;
  p.heroAskT = now;
  p.nextHero = id === p.hero ? null : id;
  if (!p.nextHero) { p.outbox.push(['hz', 'hero', p.hero, 0]); return; }
  // standing in the own camp, unhurt for a while: change on the spot. Otherwise at the next respawn.
  const base = room.world.bases[p.team];
  const home = base.playerSpawns.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 32);
  if (p.alive && p.inTank < 0 && home && now - p.lastDamageT > 5 && !p.h.drone && !p.h.beast) room.spawnPlayer(p);
  else p.outbox.push(['hz', 'hero', p.nextHero, 1]);
}

// ------------------------------------------------------------------ deployables: turrets and drones travel as soldiers
function addDevice(room, owner, dev, x, y, z, yaw, hp) {
  const X = state(room);
  let id;
  do { id = DEVICE_ID_BASE + (X.nextDev++ % 500); } while (room.soldiers.has(id));
  const d = {
    id, isPlayer: false, dev, owner, team: owner.team, name: dev === 'turret' ? '哨戒炮' : '无人机', x, y, z, yaw, pitch: 0, hp, maxHp: hp, alive: true,
    crouch: dev === 'turret', sprint: false, shield: false, ads: false, inTank: -1, respawnAt: 0, lastDamageT: -99, protectUntil: 0, fireT: -99,
    kills: 0, deaths: 0, flags: 0, info: 0, kindBits: (dev === 'turret' ? KIND.TURRET : KIND.DRONE) << INFO_KIND_SHIFT, born: room.time,
  };
  room.soldiers.set(id, d); room.refreshList(); X.devs.push(d);
  return d;
}
function removeDevice(room, d, show) {
  const X = state(room);
  if (!X.devs.includes(d)) return;
  d.alive = false; d.hp = 0;
  room.soldiers.delete(d.id); room.refreshList();
  X.devs = X.devs.filter((k) => k !== d);
  const h = d.owner.h;
  if (h) { h.turrets = h.turrets.filter((k) => k !== d); if (h.drone === d) h.drone = null; }
  if (show) room.events.push(['ha', d.owner.id, 'devx', d.dev === 'turret' ? 0 : 1, d.id, r1(d.x), r1(d.y + (d.dev === 'drone' ? 1 : 0.4)), r1(d.z)]);
}
// how: 0 battery flat or given up, 1 detonated, 2 shot down
function endDrone(room, p, how) {
  const d = p.h.drone;
  if (!d) return;
  p.h.drone = null;
  room.events.push(['ha', p.id, 'droneend', how, d.id, r1(d.x), r1(d.y + 1), r1(d.z)]);
  removeDevice(room, d, false);
}

function tickTurret(room, d, dt) {
  const now = room.time, st = d.st, w = room.world;
  if (now < d.buildUntil || now < (d.stunUntil || 0)) { d.tgt = null; return; }
  const ey = d.y + 0.62;
  if (now >= (d.thinkT || 0)) {
    d.thinkT = now + 0.2;
    let best = null, bd = st.range;
    for (const e of room.list) {
      if (!e.alive || e.team === d.team || e.inTank >= 0 || now < e.protectUntil) continue;
      let dist = Math.hypot(e.x - d.x, e.y - d.y, e.z - d.z);
      if (cloaked(e, now) && dist > 5) continue;
      if (e === d.tgt) dist -= 6;                                  // stay on the one it is already shooting
      if (dist >= bd || !w.los(d.x, ey, d.z, e.x, e.y + (e.crouch ? 0.8 : 1.2), e.z)) continue;
      bd = dist; best = e;
    }
    d.tgt = best;
  }
  const t = d.tgt;
  if (!t || !t.alive || room.soldiers.get(t.id) !== t) { d.tgt = null; d.pitch += (0 - d.pitch) * Math.min(1, dt * 3); return; }
  const ty = t.y + (t.crouch ? 0.8 : 1.15), dx = t.x - d.x, dz = t.z - d.z, flat = Math.hypot(dx, dz) || 0.01;
  const err = wrapAngle(Math.atan2(-dx, -dz) - d.yaw);
  d.yaw = wrapAngle(d.yaw + clamp(err, -3.6 * dt, 3.6 * dt));
  d.pitch = clamp(Math.atan2(ty - ey, flat), -0.6, 0.95);
  if (Math.abs(err) > 0.14 || now < (d.nextShot || 0)) return;
  d.nextShot = now + 1 / st.rate; d.fireT = now;
  const hit = Math.random() < (t.isPlayer ? 0.68 : 0.86);
  let ex = t.x, eyy = ty, ez = t.z;
  if (!hit) { const k = 1.25; ex = d.x + dx * k + (Math.random() - 0.5) * 1.6; eyy = ey + (ty - ey) * k + (Math.random() - 0.3) * 1.2; ez = d.z + dz * k + (Math.random() - 0.5) * 1.6; }
  room.events.push(['hs', d.id, SHOT.turret, r1(ex), r1(eyy), r1(ez)]);
  if (hit) room.shootSoldier(d, t, st.dmg, false, 'turret');
}

// ------------------------------------------------------------------ energy barriers
function hurtBarrier(room, b, dmg) {
  if (b.hp <= 0) return;
  b.hp -= dmg; b.dirty = true;
  if (b.hp <= 0) dropBarrier(room, b);
}
function dropBarrier(room, b) {
  const X = state(room);
  if (!X.barriers.includes(b)) return;
  X.barriers = X.barriers.filter((k) => k !== b);
  b.hp = 0;
  room.events.push(['hb', b.id, -1]);
}
/** A round from `a` on its way to `t`: stopped when one of the barriers of t's side stands in between. */
export function heroBlocks(room, a, t, dmg, w) {
  const X = room.hx;
  if (!X || !X.barriers.length || !a || NO_BARRIER.has(w)) return false;
  for (const b of X.barriers) {
    if (b.team !== t.team || b.team === a.team) continue;
    if (barrierCross(b, a.x, a.y + 1.4, a.z, t.x, t.y + 1.0, t.z) < 0) continue;
    hurtBarrier(room, b, dmg);
    return true;
  }
  return false;
}
/** A blast at (x, y, z) set off by `team` (-1: nobody's) and the soldier s: is there a barrier of his side in between? */
export function heroBlastBlocked(room, x, y, z, s, team) {
  const X = room.hx;
  if (!X || !X.barriers.length) return false;
  for (const b of X.barriers) {
    if (b.team !== s.team || b.team === team) continue;
    if (barrierCross(b, x, y + 0.5, z, s.x, s.y + 1.0, s.z) < 0) continue;
    hurtBarrier(room, b, 45);
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ damage hooks
/** What `dmg` becomes once the heroes had their say (0: nothing happens). Called by Room.damageSoldier for every hit. */
export function heroDamage(room, t, dmg, a, w, hs) {
  const now = room.time, h = t.h;
  if (h) {
    if (h.beast) dmg *= 1 - t.stats.beastDR;
    if (now < h.drUntil) dmg *= 1 - t.stats.roarDR;
    if (t.hero === 'vulcan' && BLASTS.has(w)) dmg *= 1 - t.stats.blastDR;
    if (h.beast && t.stats.undying && !h.undyingUsed && dmg >= t.hp) {
      // "undying fury": the killing blow turns the beast back into a man instead
      h.undyingUsed = true;
      beastOff(room, t);
      t.hp = Math.max(1, Math.round(t.maxHp * 0.35)); t.protectUntil = Math.max(t.protectUntil, now + 0.6); t.lastDamageT = now;
      room.events.push(['ha', t.id, 'undying']);
      return 0;
    }
    if (t.hero === 'ravager') addRage(t, Math.min(dmg, t.hp) * RAGE.taken, now);
  }
  if (a && a !== t) {
    if (a.h && a.hero === 'ravager') addRage(a, Math.min(dmg, t.hp) * RAGE.dealt * (a.h.beast ? RAGE.beastGain : 1), now);
    // a turret's rounds show up as hits on its owner's crosshair
    if (a.dev && here(room, a.owner)) a.owner.outbox.push(['h', t.id, Math.round(dmg), 0, t.hp - dmg <= 0 ? 1 : 0]);
  }
  return dmg;
}

/** Top of Room.killSoldier. Deployables are dealt with here (false: nothing more to do); otherwise returns who is credited. */
export function heroKill(room, v, a, w, hs) {
  const now = room.time;
  if (a && a.dev) a = here(room, a.owner) ? a.owner : null;            // a turret's kill is its owner's
  if (v.dev) {
    const o = v.owner;
    if (v.dev === 'drone' && o.h && o.h.drone === v) endDrone(room, o, 2);
    else removeDevice(room, v, true);
    if (a && a.isPlayer && a.team !== v.team && here(room, a)) room.giveXp(a, 25);
    return false;
  }
  if (v.h) {
    const h = v.h;
    if (h.beast) beastOff(room, v);
    if (h.cloakUntil) uncloak(room, v, now, false);
    if (h.drone) endDrone(room, v, 0);
    h.mark = null; h.spin = false; h.pierceLeft = 0; h.camo = false; h.silenceUntil = 0;
  }
  if (a && a.h && a !== v && a.alive) {
    const st = a.stats, h = a.h;
    if (a.hero === 'ravager') addRage(a, RAGE.kill, now);
    else if (a.hero === 'falcon') {
      if (st.beaconKillCd && h.cd.beacon > now && marked(room, v, a.team)) { h.cd.beacon -= st.beaconKillCd; a.outbox.push(['hc', 'beacon', -st.beaconKillCd]); }
    } else if (a.hero === 'phantom') {
      if (st.killCloak) { h.cloakUntil = Math.max(h.cloakUntil, now + st.killCloak); room.events.push(['ha', a.id, 'cloak', 1, st.killCloak, 1]); }
      if (w === 'blade') {
        if (st.bladeHeal) a.hp = Math.min(a.maxHp, a.hp + st.bladeHeal);
        if (st.chainBlink && h.backstab && h.blinks.n < st.blinkCharges) { h.blinks.n++; if (h.blinks.n >= st.blinkCharges) h.blinks.next = 0; a.outbox.push(['hc', 'blink', 1]); }
      }
    }
  }
  // an enemy carrying the Phantom's mark dies: the mark stays where he fell
  for (const p of room.players.values()) {
    const mk = p.h && p.h.mark;
    if (mk && mk.e === v) { mk.x = v.x; mk.y = v.y; mk.z = v.z; mk.e = null; }
  }
  return a;
}

export function heroTankDamage(room, t, dmg, a) {
  return room.time < (t.vulnUntil || 0) ? dmg * 1.2 : dmg;
}

/** NPC eyes: true when the NPC n cannot make out the enemy e at distance d. */
export function heroUnseen(room, n, e, d) {
  const h = e.h;
  if (h.cloakUntil > room.time && d > e.stats.cloakSee) return true;
  return !!(h.camo && e.crouch && d > 42);
}

const marked = (room, s, team) => !!room.hx && room.hx.beacons.some((k) => k.team === team && Math.hypot(s.x - k.x, s.y - k.y, s.z - k.z) < k.r);

function uncloak(room, p, now, attack) {
  const h = p.h;
  if (!h || !h.cloakUntil) return;
  if (h.cloakUntil > now && attack) h.ambushUntil = now + 1.5;         // the first strike out of the cloak hits harder
  h.cloakUntil = 0;
  room.events.push(['ha', p.id, 'cloak', 0]);
}
function ambush(p, now) {
  const h = p.h;
  if (h.ambushUntil <= now) return 1;
  h.ambushUntil = 0;
  return 1 + p.stats.ambush;
}

function beastOn(room, p) {
  const h = p.h, st = p.stats;
  h.beast = true; h.undyingUsed = false; h.clawN = 0;
  p.maxHp = st.maxHp + st.beastHp; p.hp += st.beastHp;
  room.events.push(['ha', p.id, 'beast', 1]);
}
function beastOff(room, p) {
  const h = p.h;
  if (!h.beast) return;
  h.beast = false;
  p.maxHp = p.stats.maxHp; p.hp = Math.min(p.hp, p.maxHp);
  room.events.push(['ha', p.id, 'beast', 0]);
}

// everyone of the other side within R of (x, y, z); damage falls to (1 - edge) at the rim
function radial(room, p, x, y, z, R, dmg, w, edge = 0.5) {
  let n = 0;
  for (const s of room.list) {
    if (!s.alive || s.team === p.team || s.inTank >= 0) continue;
    const d = Math.hypot(s.x - x, s.y - y, s.z - z);
    if (d >= R) continue;
    room.damageSoldier(s, dmg * (1 - edge * (d / R)), p, w, false);
    n++;
  }
  return n;
}

// ------------------------------------------------------------------ messages
export function heroText(room, p, m, now) {
  const h = p.h;
  if (!h) return false;
  switch (m.t) {
    case 'hero': switchHero(room, p, m.id, now); return true;
    case 'hf': heroFire(room, p, m, now); return true;
    case 'ha': if (p.alive && p.inTank < 0 && typeof m.a === 'string') ability(room, p, m, now); return true;
    case 'hd': droneMove(room, p, m, now); return true;
    case 'hdbg': if (DEBUG) { if (Number.isFinite(m.rage)) h.rage = m.rage; if (m.cd) { h.cd = {}; h.rockets.n = p.stats.rocketCharges | 0; h.blinks.n = p.stats.blinkCharges | 0; h.silenceUntil = 0; } } return true;
    case 'f':
      if (Number.isInteger(m.b)) shotAtBarrier(room, p, m.b, m.w === 1 ? WEAPONS.tankMG.damage : WEAPONS.rifle.damage);
      return p.hero !== 'vanguard' && m.w !== 1;              // only the Vanguard carries the rifle; the tank MG is everybody's
    case 'k':
      if (h.beast || h.drone) return true;
      if (HERO_MELEE[p.hero]) { melee(room, p, m, now); return true; }
      return false;
    case 'ab': case 'mh': return p.hero !== 'vanguard';
    case 'enter':
      if (h.beast || h.drone) return true;
      if (h.cloakUntil) uncloak(room, p, now, false);
      h.spin = false;
      return false;
    case 'tc': { const t = room.tanks[p.inTank]; return !!t && now < (t.empUntil || 0); }    // a paralysed tank cannot fire
  }
  return false;
}

function shotAtBarrier(room, p, id, dmg) {
  const X = room.hx, b = X && X.barriers.find((k) => k.id === id);
  if (b && b.team !== p.team && Math.hypot(b.x - p.x, b.z - p.z) < 600) hurtBarrier(room, b, dmg);
}

// One trigger pull of a hero weapon. The rifle's own message ('f') stays as it was.
function heroFire(room, p, m, now) {
  if (!p.alive || p.inTank >= 0 || !fin3(m.e)) return;
  const wname = HEROES[p.hero].weapon, cfg = WEAPONS[wname], h = p.h, st = p.stats;
  if (!cfg || wname === 'rifle' || h.beast || h.drone) return;
  const slow = wname === 'sniper' || wname === 'shotgun';
  let rate = cfg.rpm / 60;
  if (wname === 'sniper') rate /= Math.max(0.4, st.boltMult);
  else if (wname === 'minigun' && st.storm) rate *= cfg.stormRate;
  p.bucket = Math.min(slow ? 1.5 : 8, p.bucket + (now - p.bucketT) * rate * 1.25); p.bucketT = now;
  if (p.bucket < 1) return;
  p.bucket -= 1; p.fireT = now;
  const pierce = wname === 'sniper' && m.p === 1 && h.pierceLeft > 0 && now < h.pierceUntil + SLACK;
  if (pierce && --h.pierceLeft <= 0) h.pierceUntil = 0;
  uncloak(room, p, now, true);
  h.camo = false;
  room.events.push(['hs', p.id, pierce ? SHOT.pierce : SHOT[wname], r1(m.e[0]), r1(m.e[1]), r1(m.e[2])]);
  const heavy = pierce ? DOOR_HP : wname === 'shotgun' ? 3 : wname === 'sniper' ? 2 : 1, uv = (a) => (Array.isArray(a) ? [Number(a[0]), Number(a[1])] : [null, null]);
  if (Number.isInteger(m.d)) { const [u, v] = uv(m.du); room.hitDoor(m.d, heavy, u, v, p.x, p.z); }
  if (Number.isInteger(m.g)) { const [u, v] = uv(m.gu); room.hitWindow(m.g, heavy, u, v, p.x, p.z); }
  if (Number.isInteger(m.b)) shotAtBarrier(room, p, m.b, cfg.damage * (cfg.pellets || 1));
  if (pierce && Number.isInteger(m.tk)) {
    const t = room.tanks[m.tk];
    if (t && t.alive && t.team !== p.team && Math.hypot(t.x - p.x, t.z - p.z) < cfg.range + 25) room.damageTank(t, st.pierceTank, p);
  }
  const hits = Array.isArray(m.h) ? (Array.isArray(m.h[0]) ? m.h : [m.h]) : [];
  let budget = cfg.pellets || (pierce ? 8 : 1);
  for (const hit of hits.slice(0, 12)) {
    if (!Array.isArray(hit) || budget <= 0) break;
    const tg = room.soldiers.get(hit[0] | 0), zone = hit[1] | 0, n = cfg.pellets ? clamp(hit[2] | 0, 1, budget) : 1;
    budget -= n;
    if (!tg || !tg.alive || tg.team === p.team || tg.inTank >= 0) continue;
    const dist = dist3(tg, p);
    if (dist > cfg.range + 25) continue;
    let dmg = (pierce ? cfg.pierceDamage * st.pierceMult : cfg.damage) * (zone === 1 ? cfg.headMult : zone === 2 ? cfg.limbMult : 1) * n;
    dmg *= st.rifleDamageMult * lerp(1, cfg.falloffMin, clamp((dist - cfg.falloffStart) / (cfg.falloffEnd - cfg.falloffStart), 0, 1));
    if (wname === 'sniper') {
      dmg *= 1 + clamp((dist - cfg.longStart) * cfg.longStep, 0, cfg.longMax);       // "long shot"
      if (st.markDmg && marked(room, tg, p.team)) dmg *= 1 + st.markDmg;
      if (st.highDmg && p.y - tg.y > 3) dmg *= 1 + st.highDmg;
    }
    dmg *= ambush(p, now);
    if (pierce) room.damageSoldier(tg, dmg, p, 'pierce', zone === 1);               // goes through shields and barriers as well
    else room.shootSoldier(p, tg, dmg, zone === 1, wname);
  }
}

// The wrench and the phase blade (everybody else cuts with the combat knife, in Room.onText).
function melee(room, p, m, now) {
  if (!p.alive || p.inTank >= 0) return;
  const K = HERO_MELEE[p.hero], st = p.stats, h = p.h;
  if (now - (p.knifeT ?? -9) < K.cooldown * 0.85) return;
  p.knifeT = now;
  const reach = K.range + 1.8, uv = (a) => (Array.isArray(a) ? [Number(a[0]), Number(a[1])] : [null, null]);
  let res = 0;                                                         // 0 air, 1 flesh, 2 something solid, 3 a repair
  uncloak(room, p, now, true);
  if (Number.isInteger(m.d)) { const d = room.world.doors[m.d]; if (d && Math.hypot(d.x - p.x, d.z - p.z) < reach) { const [u, v] = uv(m.du); room.hitDoor(m.d, KNIFE.doorHits, u, v, p.x, p.z); res = 2; } }
  if (Number.isInteger(m.g)) { const g = room.world.windows[m.g]; if (g && Math.hypot(g.x - p.x, g.z - p.z) < reach) { const [u, v] = uv(m.gu); room.hitWindow(m.g, WINDOW_HP, u, v, p.x, p.z); res = 2; } }
  if (p.hero === 'forge' && Array.isArray(m.r)) {
    if (m.r[0] === 't') {
      const t = room.tanks[m.r[1] | 0];
      if (t && t.alive && t.team === p.team && t.hp < t.maxHp && Math.hypot(t.x - p.x, t.z - p.z) < reach + TANK.radius + 1.5) { t.hp = Math.min(t.maxHp, t.hp + st.repair); res = 3; }
    } else {
      const d = room.soldiers.get(m.r[1] | 0);
      if (d && d.dev === 'turret' && d.alive && d.team === p.team && d.hp < d.maxHp && dist3(d, p) < reach + 1) { d.hp = Math.min(d.maxHp, d.hp + st.repair); res = 3; }
    }
  }
  if (Array.isArray(m.h)) {
    const tg = room.soldiers.get(m.h[0] | 0);
    if (tg && tg.alive && tg.team !== p.team && tg.inTank < 0 && dist3(tg, p) < reach) {
      const dx = p.x - tg.x, dz = p.z - tg.z, dl = Math.hypot(dx, dz) || 1, back = !tg.dev && (-Math.sin(tg.yaw) * dx - Math.cos(tg.yaw) * dz) / dl < -0.35;
      h.backstab = back;
      room.shootSoldier(p, tg, K.damage * (back ? K.backMult : 1) * (p.hero === 'phantom' ? st.bladeMult : 1) * ambush(p, now), false, K.id);
      h.backstab = false;
      res = 1;
    }
  }
  room.events.push(['kn', p.id, res]);
}

function droneMove(room, p, m, now) {
  const d = p.h.drone;
  if (!d || !fin(m.x, m.y, m.z)) return;
  let dx = m.x - d.fx, dy = m.y - d.fy, dz = m.z - d.fz;
  const l = Math.hypot(dx, dy, dz), max = p.stats.droneSpeed * 1.6 * Math.max(0.05, now - d.moveT) + 1.5;
  d.moveT = now;
  if (l > max) { const k = max / l; dx *= k; dy *= k; dz *= k; }
  d.fx = clamp(d.fx + dx, -BOUND_X, BOUND_X); d.fy = clamp(d.fy + dy, -30, 120); d.fz = clamp(d.fz + dz, -BOUND_Z, BOUND_Z);
  d.x = d.fx; d.y = d.fy - 1; d.z = d.fz;                   // as a "soldier" its feet are a metre below, so rounds aimed at the chest find it
  d.yaw = Number.isFinite(m.yaw) ? m.yaw : d.yaw; d.pitch = clamp(Number.isFinite(m.pitch) ? m.pitch : 0, -1.5, 1.5);
}

// what still works while an EMP has silenced the player: the weapon itself and what merely reports state
const FREE = new Set(['scope', 'camo', 'spin', 'land', 'claw', 'rhit', 'boom', 'dquit']);

function ability(room, p, m, now) {
  const h = p.h, st = p.stats, a = m.a, X = state(room), w = room.world, ev = room.events;
  if (h.drone && a !== 'boom' && a !== 'dquit') return;
  if (now < h.silenceUntil && !FREE.has(a)) return;
  const near = (max) => fin(m.x, m.y, m.z) && Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z) <= max;
  switch (p.hero + ':' + a) {
    // ---------------------------------------------------------------- 猎隼
    case 'falcon:scope': h.zoom = clamp(m.z | 0, 0, 16); break;
    case 'falcon:camo': h.camo = !!m.on && !!st.camo; break;
    case 'falcon:beacon': {
      if (!near(st.beaconRange + 12) || !use(p, 'beacon', st.beaconCd, now)) break;
      X.beacons.push({ owner: p, team: p.team, x: m.x, y: m.y, z: m.z, r: st.beaconRadius, until: now + st.beaconTime });
      ev.push(['ha', p.id, 'beacon', r1(m.x), r1(m.y), r1(m.z), st.beaconRadius, st.beaconTime, p.team]);
      break;
    }
    case 'falcon:grapple':
      if (!near(st.grappleRange + 4) || !use(p, 'grapple', st.grappleCd, now)) break;
      ev.push(['ha', p.id, 'grapple', r1(m.x), r1(m.y), r1(m.z)]);
      break;
    case 'falcon:pierce':
      if (!use(p, 'pierce', st.pierceCd, now)) break;
      h.pierceUntil = now + st.pierceWindow; h.pierceLeft = st.pierceShots;
      ev.push(['ha', p.id, 'pierce']);
      break;

    // ---------------------------------------------------------------- 狂兽
    case 'ravager:roar': {
      if (!use(p, 'roar', st.roarCd, now)) break;
      addRage(p, st.roarRage / st.rageGain, now);                   // a flat 25, whatever the talents
      h.drUntil = now + st.roarDRTime;
      for (const s of room.list) {
        if (!s.alive || s.inTank >= 0 || dist3(s, p) > st.roarRadius) continue;
        if (s.team !== p.team) {
          if (s.isPlayer) s.outbox.push(['hz', 'slow', st.roarSlow, st.roarSlowTime]);
          else if (s.ai) { s.ai.flinchUntil = now + st.roarStun; s.ai.burst = 0; s.ai.nextBurst = Math.max(s.ai.nextBurst, now + st.roarStun); }
          else if (s.dev === 'turret') s.stunUntil = now + st.roarStun * 0.5;
        } else if (st.roarFrenzy && s.ai) s.frenzyUntil = now + 6;
      }
      ev.push(['ha', p.id, 'roar', st.roarRadius]);
      break;
    }
    case 'ravager:pounce':
      if (!use(p, 'pounce', st.pounceCd, now)) break;
      h.pounceT = now;
      ev.push(['ha', p.id, 'pounce']);
      break;
    case 'ravager:land': {
      if (now - h.pounceT > 4) break;
      h.pounceT = -99;
      const R = h.beast ? st.pounceBeastRadius : st.pounceRadius, dmg = h.beast ? st.pounceBeastDamage : st.pounceDamage;
      radial(room, p, p.x, p.y, p.z, R, dmg, 'pounce', 0.4);
      if (h.beast) for (const t of room.tanks) if (t.alive && t.team !== p.team && Math.hypot(t.x - p.x, t.z - p.z) < R + TANK.radius) room.damageTank(t, dmg * 0.6 * st.beastTankMult, p);
      ev.push(['ha', p.id, 'land', r1(p.x), r1(p.y), r1(p.z), R]);
      break;
    }
    case 'ravager:beast':
      if (h.beast) { beastOff(room, p); break; }
      if (h.rage < st.rageNeed - 1) break;
      beastOn(room, p);
      break;
    case 'ravager:claw': {
      if (!h.beast || now - h.clawT < st.clawRate * 0.85) break;
      if (now - h.clawT > 1.6) h.clawN = 0;
      h.clawT = now; p.fireT = now;
      const heavy = ++h.clawN >= 3;
      if (heavy) h.clawN = 0;
      const dmg = (heavy ? st.clawHeavy : st.clawDamage) * st.clawMult, reach = st.clawRange + 2.5;
      let n = 0;
      for (const id of ids(m.h, 8)) {
        const s = room.soldiers.get(id);
        if (!s || !s.alive || s.team === p.team || s.inTank >= 0 || dist3(s, p) > reach) continue;
        room.shootSoldier(p, s, dmg, false, 'claw'); n++;
        if (!heavy || !s.alive || s.dev) continue;
        const dx = s.x - p.x, dz = s.z - p.z, l = Math.hypot(dx, dz) || 1;
        if (s.isPlayer) { if (s.hero !== 'vulcan') s.outbox.push(['hz', 'push', r1((dx / l) * st.clawKnock * 2), r1((dz / l) * st.clawKnock * 2), 4]); }
        else if (s.ai) { s.x += (dx / l) * 1.4; s.z += (dz / l) * 1.4; w.collide(s, 0.4, 1.7, 0.55); s.ai.flinchUntil = now + 0.7; s.ai.burst = 0; }
      }
      for (const id of ids(m.k, 2)) {
        const t = room.tanks[id];
        if (t && t.alive && t.team !== p.team && Math.hypot(t.x - p.x, t.z - p.z) < reach + TANK.radius) room.damageTank(t, st.clawTank * st.clawMult * st.beastTankMult * (heavy ? 1.6 : 1), p);
      }
      if (Number.isInteger(m.d)) { const d = w.doors[m.d]; if (d && Math.hypot(d.x - p.x, d.z - p.z) < reach) room.hitDoor(m.d, DOOR_HP, 0, 0, p.x, p.z); }
      if (Number.isInteger(m.g)) { const g = w.windows[m.g]; if (g && Math.hypot(g.x - p.x, g.z - p.z) < reach) room.hitWindow(m.g, WINDOW_HP, 0, 0, p.x, p.z); }
      if (n && st.clawHeal && p.alive) p.hp = Math.min(p.maxHp, p.hp + st.clawHeal * n);
      ev.push(['ha', p.id, 'claw', heavy ? 1 : 0, n]);
      break;
    }
    case 'ravager:bslam': {
      if (!h.beast || !use(p, 'bslam', st.bslamCd, now)) break;
      const R = st.bslamRadius, dmg = st.bslamDamage * st.bslamMult;
      radial(room, p, p.x, p.y, p.z, R, dmg, 'bslam', 0.5);
      for (const t of room.tanks) if (t.alive && t.team !== p.team && Math.hypot(t.x - p.x, t.z - p.z) < R + TANK.radius) room.damageTank(t, dmg * 0.6 * st.beastTankMult, p);
      for (const d of w.doors) if (!d.broken && Math.hypot(d.x - p.x, d.y - p.y - 1, d.z - p.z) < R * 0.8) room.hitDoor(d.i, DOOR_HP, 0, -0.3, p.x, p.z, 1);
      for (const g of w.windows) if (!g.broken && Math.hypot(g.x - p.x, g.y - p.y - 1, g.z - p.z) < R) room.hitWindow(g.i, WINDOW_HP, 0, 0, p.x, p.z, 1);
      ev.push(['ha', p.id, 'bslam', r1(p.x), r1(p.y), r1(p.z), R]);
      break;
    }

    // ---------------------------------------------------------------- 火神
    case 'vulcan:spin': h.spin = !!m.on; break;
    case 'vulcan:rocket': {
      if (!fin3(m.o) || !fin3(m.d) || Math.hypot(m.o[0] - p.x, m.o[1] - p.y - 1.4, m.o[2] - p.z) > 5) break;
      if (!spend(h.rockets, st.rocketCharges, st.rocketCd, now)) break;
      const l = Math.hypot(m.d[0], m.d[1], m.d[2]) || 1;
      h.shots.push({ t: now, x: m.o[0], y: m.o[1], z: m.o[2] });
      p.fireT = now;
      ev.push(['ha', p.id, 'rocket', r1(m.o[0]), r1(m.o[1]), r1(m.o[2]), +(m.d[0] / l).toFixed(3), +(m.d[1] / l).toFixed(3), +(m.d[2] / l).toFixed(3)]);
      break;
    }
    case 'vulcan:rhit': {
      const s = h.shots.shift();
      if (!s || !fin(m.x, m.y, m.z)) break;
      if (Math.hypot(m.x - s.x, m.y - s.y, m.z - s.z) > st.rocketSpeed * (now - s.t + 0.6) + 6) break;
      room.explode(m.x, m.y, m.z, st.rocketRadius, st.rocketDamage * st.rocketMult, p, 'rocket', Number.isInteger(m.th) ? m.th : -1, st.rocketTank, st.rocketNearTank);
      break;
    }
    case 'vulcan:barrier': {
      if (!near(8) || !fin(m.yaw) || !use(p, 'barrier', st.barrierCd, now)) break;
      if (h.barrier) dropBarrier(room, h.barrier);
      const b = { id: X.nextBarrier++, owner: p, team: p.team, x: m.x, y: w.groundAt(m.x, m.z, m.y + 0.6, 0.6), z: m.z, yaw: wrapAngle(m.yaw), w: st.barrierW, h: st.barrierH, hp: st.barrierHp, maxHp: st.barrierHp, until: now + st.barrierTime, heal: st.barrierHeal };
      if (!Number.isFinite(b.y) || Math.abs(b.y - m.y) > 3) b.y = m.y;
      X.barriers.push(b); h.barrier = b;
      ev.push(['hw', b.id, b.team, r1(b.x), r1(b.y), r1(b.z), r2(b.yaw), b.w, b.h, st.barrierTime]);
      break;
    }
    case 'vulcan:barrage': {
      if (!use(p, 'barrage', st.barrageCd, now)) break;
      const tg = [], reach = st.barrageRange + 20;
      for (const id of ids(m.s, 8)) { const s = room.soldiers.get(id); if (s && s.alive && s.team !== p.team && s.inTank < 0 && dist3(s, p) < reach && !tg.some((k) => k.s === s)) tg.push({ s }); }
      for (const id of ids(m.k, 4)) { const t = room.tanks[id]; if (t && t.alive && t.team !== p.team && Math.hypot(t.x - p.x, t.z - p.z) < reach && !tg.some((k) => k.t === t)) tg.push({ t }); }
      // nothing locked: the salvo comes down around the point under the crosshair
      const ax = near(reach) ? m.x : p.x - Math.sin(p.yaw) * 30, az = near(reach) ? m.z : p.z - Math.cos(p.yaw) * 30, ay = near(reach) ? m.y : w.surfaceAt(ax, az);
      const list = [];
      for (let i = 0; i < st.barrageCount; i++) {
        const k = tg.length ? tg[i % tg.length] : null, delay = 0.25 + i * 0.14;
        let x = ax, y = ay, z = az;
        if (k) { const o = k.s || k.t; x = o.x; y = o.y; z = o.z; }
        else { const an = Math.random() * 6.283, r = 1 + Math.random() * 5; x += Math.cos(an) * r; z += Math.sin(an) * r; y = Math.max(y, w.surfaceAt(x, z)); }
        const flight = clamp(Math.hypot(x - p.x, z - p.z) / 40, 0.8, 2.4);
        list.push(k ? [k.s ? 0 : 1, (k.s || k.t).id, 0, 0, r2(delay), r2(flight)] : [2, r1(x), r1(y), r1(z), r2(delay), r2(flight)]);
        X.pending.push({ at: now + delay + flight, fn: () => {
          if (!here(room, p)) return;
          let th = -1;
          if (k && k.s) { x = k.s.x; y = k.s.y + 0.9; z = k.s.z; }                    // homing: wherever the target is by now
          else if (k) { x = k.t.x; y = k.t.y + 1.4; z = k.t.z; th = k.t.id; }
          room.explode(x, y, z, st.barrageRadius, st.barrageDamage, p, 'barrage', th, st.barrageTank, st.barrageTank * 0.4);
        } });
      }
      p.fireT = now;
      ev.push(['ha', p.id, 'barrage', list]);
      break;
    }

    // ---------------------------------------------------------------- 铸匠
    case 'forge:turret': {
      if (!near(st.turretPlace + 3) || !fin(m.yaw) || !use(p, 'turret', st.turretCd, now)) break;
      while (h.turrets.length >= st.turretMax) removeDevice(room, h.turrets[0], true);
      let y = w.groundAt(m.x, m.z, m.y + 0.6, 0.6);
      if (!Number.isFinite(y) || Math.abs(y - m.y) > 3) y = m.y;
      const d = addDevice(room, p, 'turret', m.x, y, m.z, wrapAngle(m.yaw), st.turretHp);
      d.buildUntil = now + Math.max(0.3, st.turretBuild);
      d.st = { range: st.turretRange, dmg: st.turretShot * st.turretDmg, rate: st.turretRate };
      h.turrets.push(d);
      ev.push(['ha', p.id, 'turret', d.id, r1(d.x), r1(d.y), r1(d.z), r2(d.buildUntil - now)]);
      break;
    }
    case 'forge:emp': {
      if (!near(st.empThrow + 12) || !use(p, 'emp', st.empCd, now)) break;
      const x = m.x, y = m.y, z = m.z, delay = r2(0.4 + Math.hypot(x - p.x, z - p.z) * 0.024);
      ev.push(['ha', p.id, 'emp', r1(x), r1(y), r1(z), delay]);
      X.pending.push({ at: now + delay, fn: () => { if (here(room, p)) empBurst(room, p, x, y, z, st); } });
      break;
    }
    case 'forge:drone': {
      const again = now < h.swarmUntil;                               // "swarm": a second one right after the first went off
      if (!again && !use(p, 'drone', st.droneCd, now)) break;
      h.swarmUntil = 0;
      const fx = p.x - Math.sin(p.yaw) * 1.2, fz = p.z - Math.cos(p.yaw) * 1.2, fy = p.y + 1.7, time = st.droneTime * (again ? 0.5 : 1);
      const d = addDevice(room, p, 'drone', fx, fy - 1, fz, p.yaw, st.droneHp);
      Object.assign(d, { fx, fy, fz, moveT: now, until: now + time, second: again });
      h.drone = d;
      ev.push(['ha', p.id, 'drone', d.id, r1(time)]);
      break;
    }
    case 'forge:boom': {
      const d = h.drone;
      if (!d) break;
      const x = d.fx, y = d.fy, z = d.fz;
      if (st.swarm && !d.second) h.swarmUntil = now + 4;
      endDrone(room, p, 1);
      room.explode(x, y, z, st.droneRadius, st.droneDamage * st.droneMult, p, 'drone', Number.isInteger(m.th) ? m.th : -1, st.droneTank, st.droneTank * 0.35);
      break;
    }
    case 'forge:dquit': endDrone(room, p, 0); break;

    // ---------------------------------------------------------------- 幽影
    case 'phantom:cloak':
      if (!use(p, 'cloak', st.cloakCd, now)) break;
      h.cloakUntil = now + st.cloakTime; h.ambushUntil = 0;
      ev.push(['ha', p.id, 'cloak', 1, st.cloakTime, 0]);
      break;
    case 'phantom:blink':
      if (!near(st.blinkRange + 3.5) || !spend(h.blinks, st.blinkCharges, st.blinkCd, now)) break;
      ev.push(['ha', p.id, 'blink', r1(p.x), r1(p.y), r1(p.z), r1(m.x), r1(m.y), r1(m.z)]);
      p.x = m.x; p.y = m.y; p.z = m.z;
      break;
    case 'phantom:mark': {
      const tg = Number.isInteger(m.id) ? room.soldiers.get(m.id) : null;
      if (tg ? !(tg.alive && tg.team !== p.team && tg.inTank < 0 && dist3(tg, p) < st.markRange + 12) : !near(st.markRange + 12)) break;
      if (!use(p, 'mark', st.markCd, now)) break;
      uncloak(room, p, now, true);
      h.mark = tg ? { e: tg, x: tg.x, y: tg.y, z: tg.z, until: now + st.markTime } : { e: null, x: m.x, y: m.y, z: m.z, until: now + st.markTime };
      ev.push(['ha', p.id, 'mark', tg ? tg.id : 0, r1(h.mark.x), r1(h.mark.y), r1(h.mark.z), st.markTime]);
      if (tg) room.shootSoldier(p, tg, st.markDamage * ambush(p, now), false, 'mark');
      break;
    }
    case 'phantom:markgo': {
      const mk = h.mark;
      if (!mk || now > mk.until + SLACK || !fin(m.x, m.y, m.z)) break;
      h.mark = null;
      const tg = mk.e && mk.e.alive && room.soldiers.get(mk.e.id) === mk.e ? mk.e : null;
      const cx = tg ? tg.x : mk.x, cy = tg ? tg.y : mk.y, cz = tg ? tg.z : mk.z;
      if (Math.hypot(m.x - cx, m.y - cy, m.z - cz) > 6) break;
      ev.push(['ha', p.id, 'markgo', r1(p.x), r1(p.y), r1(p.z), r1(m.x), r1(m.y), r1(m.z), tg ? tg.id : 0]);
      p.x = m.x; p.y = m.y; p.z = m.z;
      uncloak(room, p, now, false);
      if (!tg) break;
      // the blade goes off in him; whoever stands next to him gets half
      for (const s of room.list) {
        if (s === tg || !s.alive || s.team === p.team || s.inTank >= 0 || dist3(s, tg) > st.markBoomRadius) continue;
        room.damageSoldier(s, st.markBoom * 0.5, p, 'mark', false);
      }
      room.damageSoldier(tg, st.markBoom, p, 'mark', false);
      break;
    }
  }
}

function empBurst(room, p, x, y, z, st) {
  const now = room.time, X = state(room), R = st.empRadius, tanks = [];
  for (const t of room.tanks) {
    if (!t.alive || t.team === p.team || Math.hypot(t.x - x, t.z - z) > R + TANK.radius) continue;
    t.empUntil = now + st.empTank; tanks.push(t.id);
    if (st.empOverload) { t.vulnUntil = now + 5; room.damageTank(t, 150, p); }
  }
  for (const s of [...room.list]) {
    if (!s.alive || s.team === p.team || Math.hypot(s.x - x, s.y + 1 - y, s.z - z) > R) continue;
    if (s.dev === 'drone') { room.killSoldier(s, p, 'emp', false); continue; }
    if (s.dev === 'turret') s.stunUntil = now + 4;
    if (s.inTank >= 0) continue;
    if (s.isPlayer) {
      if (s.h) { s.h.silenceUntil = now + st.empSilence; uncloak(room, s, now, false); }
      s.outbox.push(['hz', 'silence', st.empSilence]);
      if (s.shieldEnergy > 0) { s.shieldEnergy = 0; s.shieldBroken = true; s.shieldOffT = now; }        // the Vanguard's shield collapses
    } else if (s.ai) { s.ai.flinchUntil = now + st.empStun; s.ai.burst = 0; s.ai.nextBurst = Math.max(s.ai.nextBurst, now + st.empStun); }
    room.damageSoldier(s, st.empDamage, p, 'emp', false);
  }
  for (const b of [...X.barriers]) if (b.team !== p.team && Math.hypot(b.x - x, b.z - z) < R + b.w / 2) dropBarrier(room, b);
  room.events.push(['ha', p.id, 'empx', r1(x), r1(y), r1(z), R, tanks, st.empTank]);
}

// ------------------------------------------------------------------ every tick (before the room's own)
export function tickHeroes(room, dt) {
  const X = state(room), now = room.time;
  for (const p of room.players.values()) {
    const h = p.h;
    if (!h) continue;
    const st = p.stats;
    // maximum hp follows the talents and the beast form, whoever changed either
    const want = st.maxHp + (h.beast ? st.beastHp : 0);
    if (p.maxHp !== want) { p.maxHp = want; if (p.hp > want) p.hp = want; }
    p.kindBits = KIND[p.hero] << INFO_KIND_SHIFT;
    if (!p.alive) continue;
    if (p.hero === 'ravager') {
      if (h.beast) {
        h.rage -= st.beastDrain * st.beastDrainMult * dt;
        if (h.rage <= 0 || p.inTank >= 0) { h.rage = Math.max(0, h.rage); beastOff(room, p); }
      } else if (h.rage > 0 && now - h.fightT > RAGE.decayDelay) h.rage = Math.max(0, h.rage - RAGE.decay * dt);
      const r = Math.round(h.rage);
      if (r !== h.rageSent && now >= h.rageT) { h.rageSent = r; h.rageT = now + 0.1; p.outbox.push(['hr', r]); }
    }
    if (h.cloakUntil && now >= h.cloakUntil) uncloak(room, p, now, false);
    if (h.drone && now >= h.drone.until) endDrone(room, p, 0);
    if (h.shots.length && now - h.shots[0].t > 9) h.shots.shift();
    if (h.barrier && h.barrier.hp <= 0) h.barrier = null;
    // "field supply": the Vulcan mends behind his own barrier
    const b = h.barrier;
    if (b && b.heal && p.hp < p.maxHp && Math.hypot(p.x - b.x, p.z - b.z) < 4.5) p.hp = Math.min(p.maxHp, p.hp + b.heal * dt);
    const alt = h.beast || h.cloakUntil > now || (h.spin && p.hero === 'vulcan') || (p.hero === 'falcon' && p.ads && h.zoom >= 8) || !!h.drone;
    if (alt) p.kindBits |= INFO_ALT;
  }
  if (X.barriers.length) {
    for (const b of [...X.barriers]) {
      if (now >= b.until) { dropBarrier(room, b); continue; }
      if (b.dirty) { b.dirty = false; room.events.push(['hb', b.id, Math.max(1, Math.round((b.hp / b.maxHp) * 100))]); }
    }
  }
  if (X.beacons.length) X.beacons = X.beacons.filter((k) => now < k.until);
  for (const d of X.devs) {
    if (!here(room, d.owner)) { removeDevice(room, d, true); continue; }
    if (d.dev === 'turret' && d.alive) tickTurret(room, d, dt);
  }
  if (X.pending.length) {
    const due = X.pending.filter((k) => now >= k.at);
    if (due.length) { X.pending = X.pending.filter((k) => now < k.at); for (const k of due) k.fn(); }
  }
}

// ------------------------------------------------------------------ the lobby: talents outside any battle
// POST /api/profile {token}            -> { ok, token, heroes: { <hero>: { hero, xp, level, next, talents, points, kills } } }
// POST /api/talent  {token, hero, node}   POST /api/respec {token, hero}     same answer, after the change
// The token travels in the body, never in the address. A token the server does not know gets an empty record and no
// profile is created for it — that happens when the player first joins a battle.
export function heroHttp(req, res, url, profiles, rooms) {
  if (url !== '/api/profile' && url !== '/api/talent' && url !== '/api/respec') return false;
  if (req.method !== 'POST') { res.writeHead(405); res.end(); return true; }
  let body = '', dead = false;
  req.setEncoding('utf8');
  req.on('data', (c) => { if (dead) return; body += c; if (body.length > 2048) { dead = true; res.writeHead(413); res.end(); req.destroy(); } });
  req.on('end', () => {
    if (dead) return;
    let m = null;
    try { m = JSON.parse(body); } catch { /* not JSON */ }
    if (!m || typeof m !== 'object') { res.writeHead(400); res.end(); return; }
    const known = typeof m.token === 'string' && /^[a-f0-9]{32}$/.test(m.token) && Object.prototype.hasOwnProperty.call(profiles.data, m.token);
    const heroes = {};
    let ok = url === '/api/profile';
    if (known) {
      const { profile } = profiles.get(m.token);
      const hero = typeof m.hero === 'string' && validHero(m.hero) === m.hero ? m.hero : null;
      if (url === '/api/talent') ok = !!hero && typeof m.node === 'string' && profiles.learn(profile, hero, m.node);
      else if (url === '/api/respec') { ok = !!hero; if (ok) profiles.respec(profile, hero); }
      // somebody fighting with this very profile right now gets the new numbers at once
      if (ok && url !== '/api/profile') for (const r of rooms.values()) for (const p of r.players.values()) if (p.profile === profile) { r.recalcStats(p); r.sendProfile(p); }
      for (const id of HERO_ORDER) heroes[id] = profiles.heroView(profile, id);
    } else for (const id of HERO_ORDER) heroes[id] = { hero: id, xp: 0, level: 1, next: xpForLevel(1), talents: {}, points: 0, kills: 0 };
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok, token: known ? m.token : null, heroes }));
  });
  return true;
}
