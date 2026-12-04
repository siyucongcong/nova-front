// One Room = one never-ending battlefield instance (authoritative simulation).
import { BUILD, DAY, DOOR_HP, WINDOW_HP, MAX_PLAYERS, NPC_PER_TEAM, NPC_ID_BASE, NPC, WEAPONS, TANK, FLAG, INFO, XP, NPC_NAMES, computeStats, KNIFE } from '../shared/config.js';
import { clamp, lerp } from '../shared/util.js';
import { BOUND_X, BOUND_Z } from '../shared/world.js';
import { encodeBody, encodeSnapshot, decodeInput } from '../shared/protocol.js';
import { spawnNpc, updateNpc, onNpcHit, npcStats } from './npc.js';
import { validHero } from './profiles.js';
import { heroSpawn, heroLeave, heroText, heroBlocks, heroDamage, heroKill, heroTankDamage, heroBlastBlocked } from './heroes.js';
import { crushSample, crushReset, tankCrush } from './crush.js';

const DEBUG = !!process.env.NF_DEBUG; // dev only: allows teleporting for automated screenshots
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const fin3 = (a) => Array.isArray(a) && a.length >= 3 && Number.isFinite(a[0]) && Number.isFinite(a[1]) && Number.isFinite(a[2]);

export class Room {
  constructor(code, world, profiles) {
    this.code = code; this.world = world; this.profiles = profiles;
    this.time = 0; this.players = new Map(); this.soldiers = new Map(); this.list = [];
    this.events = []; this.grenades = []; this.teamKills = [0, 0];
    this.nextPlayerId = 1; this.rosterT = 0; this.emptySince = Date.now();
    this.npcs = [];
    for (let team = 0; team < 2; team++) for (let i = 0; i < NPC_PER_TEAM; i++) {
      const id = NPC_ID_BASE + team * NPC_PER_TEAM + i;
      const n = { id, isPlayer: false, team, name: NPC_NAMES[(id - NPC_ID_BASE) % NPC_NAMES.length], x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hp: NPC.hp, maxHp: NPC.hp, alive: true, crouch: false, sprint: false, shield: false, ads: false, inTank: -1, respawnAt: 0, lastDamageT: -99, protectUntil: 0, fireT: -99, kills: 0, deaths: 0, flags: 0, info: 0 };
      spawnNpc(this, n, true);
      this.npcs.push(n); this.soldiers.set(id, n);
    }
    this.tanks = [];
    for (const base of world.bases) for (const [bay, pad] of base.tankPads.entries()) {
      const t = { id: this.tanks.length, team: base.team, bay, home: pad, respawn: 0, x: pad.x, y: world.surfaceAt(pad.x, pad.z), z: pad.z, yaw: pad.yaw, turretYaw: pad.yaw, gunPitch: 0, hp: TANK.hp, maxHp: TANK.hp, alive: true, driver: -1, respawnAt: 0, lastUsedT: 0, lastDamageT: -99, lastFire: -99, shellPending: false, flags: 0 };
      this.tanks.push(t);
    }
    this.refreshList();
  }

  // ---- doors and windows: the room owns their state, clients mirror it from these events
  // (u, v): where on the leaf the round struck, metres from its centre; (sx, sz): where it came from — clients use both to
  // knock the right boards out and throw the wreckage the right way. big = an explosion did it.
  hitDoor(i, n = 1, u = null, v = null, sx = null, sz = null, big = 0) {
    const d = this.world.doors[i]; if (!d || d.broken) return;
    const hp = (this.doorHp ||= this.world.doors.map(() => DOOR_HP));
    if (u === null || !Number.isFinite(u) || !Number.isFinite(v)) { u = (Math.random() - 0.5) * d.w * 0.8; v = (Math.random() - 0.5) * d.h * 0.8; }
    u = clamp(u, -d.w / 2, d.w / 2); v = clamp(v, -d.h / 2, d.h / 2);
    const side = sx === null ? 1 : (sx - d.x) * d.nx + (sz - d.z) * d.nz >= 0 ? 1 : -1;       // +1: struck from the outside
    if ((hp[i] -= n) <= 0) { this.world.breakDoor(i, true); this.events.push(['db', i, r2(u), r2(v), side, big]); }
    else this.events.push(['dh', i, Math.round((hp[i] / DOOR_HP) * 100), r2(u), r2(v), side]);
  }
  hitWindow(i, n = 1, u = null, v = null, sx = null, sz = null, big = 0) {
    const g = this.world.windows[i]; if (!g || g.broken) return;
    const hp = (this.winHp ||= this.world.windows.map(() => WINDOW_HP));
    if (u === null || !Number.isFinite(u) || !Number.isFinite(v)) { u = (Math.random() - 0.5) * g.w * 0.8; v = (Math.random() - 0.5) * g.h * 0.8; }
    u = clamp(u, -g.w / 2, g.w / 2); v = clamp(v, -g.h / 2, g.h / 2);
    const side = sx === null ? 1 : (sx - g.x) * g.nx + (sz - g.z) * g.nz >= 0 ? 1 : -1;
    if ((hp[i] -= n) <= 0) { this.world.breakWindow(i, true); this.events.push(['wb', i, r2(u), r2(v), side, big]); }
    else this.events.push(['wh', i, Math.round((hp[i] / WINDOW_HP) * 100), r2(u), r2(v), side]);
  }
  /** 0 = sunrise … 1 = next sunrise; every client derives the same sky from it */
  dayPhase() { return (DAY.start + this.time / DAY.length) % 1; }
  refreshList() { this.list = [...this.soldiers.values()]; }
  get full() { return this.players.size >= MAX_PLAYERS; }

  // ------------------------------------------------------------------ players
  addPlayer(conn, hello) {
    const { token, profile } = this.profiles.get(hello.token);
    const hero = validHero(hello.hero);
    const counts = [0, 0];
    for (const p of this.players.values()) counts[p.team]++;
    const team = counts[0] === counts[1] ? (Math.random() < 0.5 ? 0 : 1) : counts[0] < counts[1] ? 0 : 1;
    const name = String(hello.name || '').replace(/[\u0000-\u001f<>&"']/g, '').trim().slice(0, 14) || '新兵' + ((Math.random() * 900 + 100) | 0);
    const p = {
      id: this.nextPlayerId++, isPlayer: true, team, name, conn, token, profile, hero,
      x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hp: 1, maxHp: 1, alive: false, crouch: false, sprint: false, shield: false, ads: false,
      inTank: -1, respawnAt: 0, lastDamageT: -99, protectUntil: 0, fireT: -99, kills: 0, deaths: 0, score: 0, flags: 0, info: 0,
      stats: null, shieldEnergy: 0, shieldOffT: 0, shieldBroken: false, outbox: [], bucket: 6, bucketT: 0,
      cdDash: -99, cdJump: -99, dashUntil: 0, dashSet: new Set(), slamReady: 0, lastMsgT: Date.now(),
    };
    if (p.id > 990) this.nextPlayerId = 1;
    this.recalcStats(p);
    this.players.set(p.id, p); this.soldiers.set(p.id, p); this.refreshList();
    this.spawnPlayer(p);
    conn.sendText(JSON.stringify({ t: 'welcome', build: BUILD, map: this.world.map, day: this.dayPhase(), dayLen: DAY.length, doors: this.world.doors.filter((d) => d.broken).map((d) => d.i), wins: this.world.windows.filter((g) => g.broken).map((g) => g.i), id: p.id, room: this.code, team, token, time: Math.round(this.time * 1000), profile: this.profiles.heroView(profile, hero), tanks: this.tanks.map((t) => ({ id: t.id, team: t.team, bay: t.bay, home: [t.home.x, t.home.z] })), roster: this.roster() }));
    this.rosterT = 0;
    return p;
  }

  removePlayer(p) {
    if (p.inTank >= 0) { const t = this.tanks[p.inTank]; if (t) t.driver = -1; }
    heroLeave(this, p);                                  // his turrets and drone go with him (server/heroes.js)
    this.players.delete(p.id); this.soldiers.delete(p.id); this.refreshList();
    for (const n of this.npcs) if (n.ai.target === p) n.ai.target = null;
    this.rosterT = 0;
    if (!this.players.size) this.emptySince = Date.now();
    this.profiles.dirty = true;
  }

  recalcStats(p) {
    p.stats = computeStats(p.hero, p.profile.heroes[p.hero].talents);
    const ratio = p.maxHp > 0 ? p.hp / p.maxHp : 1;
    p.maxHp = p.stats.maxHp;
    p.hp = p.alive ? Math.max(1, ratio * p.maxHp) : p.hp;
  }

  spawnPlayer(p) {
    heroSpawn(this, p);                                  // a change of hero takes effect here (server/heroes.js)
    const base = this.world.bases[p.team];
    const sp = base.playerSpawns[(Math.random() * base.playerSpawns.length) | 0];
    p.x = sp.x + (Math.random() - 0.5); p.z = sp.z + (Math.random() - 0.5); p.y = this.world.surfaceAt(p.x, p.z); p.yaw = base.yaw; p.pitch = 0;
    p.hp = p.maxHp = p.stats.maxHp; p.alive = true; p.inTank = -1; p.shield = false; p.shieldEnergy = p.stats.shieldEnergy; p.shieldBroken = false;
    p.protectUntil = this.time + 3.5;
    p.outbox.push(['sp', r1(p.x), r1(p.y), r1(p.z), p.yaw]);
  }

  roster() {
    return {
      t: 'roster', day: this.dayPhase(), kills: this.teamKills,
      players: [...this.players.values()].map((p) => ({ id: p.id, n: p.name, t: p.team, l: p.profile.heroes[p.hero].level, k: p.kills, d: p.deaths, s: p.score, h: p.hero })),
    };
  }

  sendProfile(p) { p.conn.sendText(JSON.stringify({ t: 'profile', profile: this.profiles.heroView(p.profile, p.hero) })); }

  giveXp(p, amount) {
    const gained = this.profiles.addXp(p.profile, p.hero, amount);
    p.score += amount;
    p.outbox.push(['xp', amount]);
    if (gained) p.outbox.push(['lv', p.profile.heroes[p.hero].level]);
    this.sendProfile(p);
  }

  // ------------------------------------------------------------------ combat
  shieldActive(p) { return p.isPlayer && p.alive && p.shield && !p.shieldBroken && p.shieldEnergy > 0 && p.inTank < 0; }

  shieldBlocks(t, fromX, fromZ) {
    if (!this.shieldActive(t)) return false;
    const dx = fromX - t.x, dz = fromZ - t.z, d = Math.hypot(dx, dz) || 0.001;
    const dot = (-Math.sin(t.yaw) * dx - Math.cos(t.yaw) * dz) / d;
    return dot >= Math.cos((t.stats.shieldArc * Math.PI) / 180);
  }

  // A bullet from `a` that would hit `t`. Handles the Vanguard's reflecting shield.
  shootSoldier(a, t, dmg, hs, w) {
    if (!t.alive || this.time < t.protectUntil) return;
    if (heroBlocks(this, a, t, dmg, w)) return;           // an energy barrier of t's side stands in between
    if (this.shieldBlocks(t, a.x, a.z)) {
      t.shieldEnergy = Math.max(0, t.shieldEnergy - t.stats.shieldHitCost);
      if (t.stats.blockHeal) t.hp = Math.min(t.maxHp, t.hp + t.stats.blockHeal);
      this.events.push(['r', t.id, a.id, Math.round((t.shieldEnergy / t.stats.shieldEnergy) * 100) / 100]);      // (with what is left in it, 0..1: the others see it wear)
      if (t.shieldEnergy <= 0) { t.shieldBroken = true; this.events.push(['sb', t.id]); }
      if (a.inTank < 0 && w !== 'tankMG') this.damageSoldier(a, dmg * t.stats.reflectMult, t, 'reflect', false);
      return;
    }
    this.damageSoldier(t, dmg, a, w, hs);
  }

  damageSoldier(t, dmg, a, w, hs) {
    if (!t.alive || this.time < t.protectUntil || dmg <= 0) return;
    dmg = heroDamage(this, t, dmg, a, w, hs);             // damage reduction, rage … of the heroes
    if (!(dmg > 0)) return;
    t.hp -= dmg; t.lastDamageT = this.time;
    if (t.isPlayer) t.outbox.push(['d', Math.round(dmg), a ? r1(a.x) : r1(t.x), a ? r1(a.z) : r1(t.z)]);
    else if (a && t.ai) onNpcHit(this, t, a);
    if (a && a.isPlayer && a !== t) a.outbox.push(['h', t.id, Math.round(dmg), hs ? 1 : 0, t.hp <= 0 ? 1 : 0]);
    if (t.hp <= 0) this.killSoldier(t, a, w, hs);
  }

  killSoldier(v, a, w, hs) {
    a = heroKill(this, v, a, w, hs);                      // turrets and drones die there; a turret's kill is its owner's
    if (a === false) return;
    v.alive = false; v.hp = 0; v.deaths++; v.shield = false;
    v.respawnAt = this.time + (v.isPlayer ? 5 : lerp(NPC.respawn[0], NPC.respawn[1], Math.random()));
    if (v.inTank >= 0) { const t = this.tanks[v.inTank]; if (t) t.driver = -1; v.inTank = -1; }
    if (a && a !== v) {
      a.kills++; this.teamKills[a.team]++;
      if (a.isPlayer) {
        a.profile.heroes[a.hero].kills++;
        let xp = (v.isPlayer ? XP.playerKill : XP.npcKill) + (hs ? XP.headshot : 0) + (w === 'reflect' ? XP.reflectKill : 0);
        this.giveXp(a, xp);
        if (a.alive && a.stats.killHeal) a.hp = Math.min(a.maxHp, a.hp + a.stats.killHeal);
      }
    }
    this.events.push(['k', a ? a.id : 0, v.id, w, hs ? 1 : 0]);
    this.rosterT = Math.min(this.rosterT, this.time + 0.3);
  }

  damageTank(t, dmg, a) {
    if (!t.alive || dmg <= 0) return;
    dmg = heroTankDamage(this, t, dmg, a);
    t.hp -= dmg; t.lastDamageT = this.time;
    if (a && a.isPlayer) a.outbox.push(['h', -1 - t.id, Math.round(dmg), 0, t.hp <= 0 ? 1 : 0]);
    const drv = t.driver >= 0 ? this.soldiers.get(t.driver) : null;
    if (drv && drv.isPlayer) drv.outbox.push(['d', Math.round(dmg), a ? r1(a.x) : t.x, a ? r1(a.z) : t.z]);
    if (t.hp > 0) return;
    t.hp = 0; t.alive = false; t.respawnAt = this.time + TANK.respawn;
    this.events.push(['x', r1(t.x), r1(t.y + 1.2), r1(t.z), 2], ['td', t.id, TANK.respawn]);
    if (drv) { t.driver = -1; drv.inTank = -1; this.killSoldier(drv, a, 'cannon', false); }
    t.driver = -1;
    if (a && a.isPlayer) this.giveXp(a, XP.tankKill);
  }

  explode(x, y, z, radius, dmg, a, w, directTank = -1, tankDmg = 0, nearTankDmg = 0) {
    this.events.push(['x', r1(x), r1(y), r1(z), radius > 7 ? 1 : 0]);
    for (const g of this.world.windows) if (!g.broken && Math.hypot(g.x - x, g.y - y, g.z - z) < radius * 1.2 + 1) this.hitWindow(g.i, WINDOW_HP, 0, 0, x, z, 1);
    for (const d of this.world.doors) if (!d.broken && Math.hypot(d.x - x, d.y - y, d.z - z) < radius * 0.8 + 1) this.hitDoor(d.i, DOOR_HP, 0, -0.3, x, z, 1);
    const team = a ? a.team : -1;
    for (const s of this.list) {
      if (!s.alive || s.team === team || s.inTank >= 0) continue;
      const cy = s.y + 1.0, d = Math.hypot(s.x - x, cy - y, s.z - z);
      if (d >= radius || heroBlastBlocked(this, x, y, z, s, team)) continue;
      let dm = dmg * Math.pow(1 - d / radius, 0.9);
      if (d > 2 && !this.world.los(x, y + 0.6, z, s.x, cy, s.z)) dm *= 0.25;
      if (this.shieldBlocks(s, x, z)) { dm *= 0.35; this.events.push(['r', s.id, 0]); }
      this.damageSoldier(s, dm, a, w, false);
    }
    for (const t of this.tanks) {
      if (!t.alive || t.team === team) continue;
      const d = Math.hypot(t.x - x, t.y + 1.2 - y, t.z - z);
      if (t.id === directTank && d < 7) this.damageTank(t, tankDmg, a);
      else if (d < 5) this.damageTank(t, nearTankDmg, a);
    }
  }

  throwGrenade(from, x, y, z) {
    const d = Math.hypot(x - from.x, z - from.z), delay = 0.9 + d * 0.02;
    this.events.push(['g', from.id, r1(x), r1(y), r1(z), r1(delay)]);
    this.grenades.push({ at: this.time + delay, x, y, z, from });
  }

  // ------------------------------------------------------------------ network input
  onBinary(p, buf) {
    p.lastMsgT = Date.now();
    if (!p.alive || buf[0] !== 2) return;
    const m = decodeInput(buf);
    if (!m) return;
    p.yaw = m.yaw; p.pitch = clamp(m.pitch, -1.55, 1.55);
    if (p.inTank >= 0) {
      const t = this.tanks[p.inTank];
      if (t && t.alive && m.tank && Math.hypot(m.tank.x - t.x, m.tank.z - t.z) < 30 && !(this.time < t.empUntil)) {   // (a tank hit by an EMP stands still)
        t.x = clamp(m.tank.x, -BOUND_X, BOUND_X); t.z = clamp(m.tank.z, -BOUND_Z, BOUND_Z); t.y = clamp(m.tank.y, -30, 80);
        t.yaw = m.tank.yaw; t.turretYaw = m.tank.turretYaw; t.gunPitch = clamp(m.tank.gunPitch, -0.4, 0.6); t.lastUsedT = this.time;
      }
      if (t) { crushSample(t); p.x = t.x; p.y = t.y; p.z = t.z; }   // (crush.js measures the hull's speed from these reports)
      p.crouch = p.sprint = p.shield = p.ads = false;
      return;
    }
    if (!DEBUG && Math.hypot(m.x - p.x, m.z - p.z) > 45) { p.outbox.push(['sp', r1(p.x), r1(p.y), r1(p.z), p.yaw]); return; }
    p.x = clamp(m.x, -BOUND_X, BOUND_X); p.z = clamp(m.z, -BOUND_Z, BOUND_Z); p.y = clamp(m.y, -30, 90);
    p.crouch = !!(m.flags & 1); p.sprint = !!(m.flags & 2); p.ads = !!(m.flags & 8);
    const sh = !!(m.flags & 4);
    if (!sh && p.shield) p.shieldOffT = this.time;
    p.shield = sh;
  }

  onText(p, raw) {
    p.lastMsgT = Date.now();
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const now = this.time;
    if (heroText(this, p, m, now)) return;                // the new heroes' weapons and abilities (server/heroes.js)
    switch (m.t) {
      case 'f': { // one bullet (rifle or tank coax MG)
        if (!p.alive || !fin3(m.e)) break;
        const mg = m.w === 1, cfg = mg ? WEAPONS.tankMG : WEAPONS.rifle;
        if (mg !== p.inTank >= 0) break;
        const rate = (cfg.rpm / 60) * 1.25;
        p.bucket = Math.min(8, p.bucket + (now - p.bucketT) * rate); p.bucketT = now;
        if (p.bucket < 1) break;
        p.bucket -= 1; p.fireT = now;
        if (!mg && p.shield) break;
        this.events.push(['s', p.id, r1(m.e[0]), r1(m.e[1]), r1(m.e[2]), mg ? 1 : 0]);
        if (Number.isInteger(m.d)) this.hitDoor(m.d, 1, Array.isArray(m.du) ? Number(m.du[0]) : null, Array.isArray(m.du) ? Number(m.du[1]) : null, p.x, p.z);      // the round went into a house door
        if (Number.isInteger(m.g)) this.hitWindow(m.g, 1, Array.isArray(m.gu) ? Number(m.gu[0]) : null, Array.isArray(m.gu) ? Number(m.gu[1]) : null, p.x, p.z);
        if (!Array.isArray(m.h)) break;
        const tid = m.h[0] | 0, zone = m.h[1] | 0;
        if (tid < 0) break;
        const tg = this.soldiers.get(tid);
        if (!tg || !tg.alive || tg.team === p.team || tg.inTank >= 0) break;
        const dist = Math.hypot(tg.x - p.x, tg.y - p.y, tg.z - p.z);
        if (dist > cfg.range + 25) break;
        let dmg = cfg.damage * (zone === 1 ? cfg.headMult : zone === 2 ? cfg.limbMult : 1);
        if (!mg) dmg *= p.stats.rifleDamageMult * lerp(1, cfg.falloffMin, clamp((dist - cfg.falloffStart) / (cfg.falloffEnd - cfg.falloffStart), 0, 1));
        this.shootSoldier(p, tg, dmg, zone === 1, mg ? 'tankMG' : 'rifle');
        break;
      }
      case 'k': { // knife cut: the client says what the blade reached, the server checks reach and rhythm
        if (!p.alive || p.inTank >= 0 || p.shield || now - (p.knifeT ?? -9) < KNIFE.cooldown * 0.85) break;
        p.knifeT = now;
        const reach = KNIFE.range + 1.8, uv = (a) => (Array.isArray(a) ? [Number(a[0]), Number(a[1])] : [null, null]);
        let res = 0;                                                                                  // 0 air, 1 flesh, 2 something solid
        if (Number.isInteger(m.d)) { const d = this.world.doors[m.d]; if (d && Math.hypot(d.x - p.x, d.z - p.z) < reach) { const [u, v] = uv(m.du); this.hitDoor(m.d, KNIFE.doorHits, u, v, p.x, p.z); res = 2; } }
        if (Number.isInteger(m.g)) { const g = this.world.windows[m.g]; if (g && Math.hypot(g.x - p.x, g.z - p.z) < reach) { const [u, v] = uv(m.gu); this.hitWindow(m.g, WINDOW_HP, u, v, p.x, p.z); res = 2; } }
        if (Array.isArray(m.h)) {
          const tg = this.soldiers.get(m.h[0] | 0);
          if (tg && tg.alive && tg.team !== p.team && tg.inTank < 0 && Math.hypot(tg.x - p.x, tg.y - p.y, tg.z - p.z) < reach) {
            // from behind: the victim is facing away from the attacker
            const dx = p.x - tg.x, dz = p.z - tg.z, dl = Math.hypot(dx, dz) || 1, back = (-Math.sin(tg.yaw) * dx - Math.cos(tg.yaw) * dz) / dl < -0.35;
            this.shootSoldier(p, tg, KNIFE.damage * (back ? KNIFE.backMult : 1), false, 'knife');
            res = 1;
          }
        }
        this.events.push(['kn', p.id, res]);
        break;
      }
      case 'tc': { // tank cannon fired
        const t = this.tanks[p.inTank];
        if (!p.alive || !t || !fin3(m.o) || !fin3(m.d) || now - t.lastFire < WEAPONS.tankCannon.reload * 0.92) break;
        t.lastFire = now; t.shellPending = true;
        this.events.push(['tc', t.id, r1(m.o[0]), r1(m.o[1]), r1(m.o[2]), +m.d[0].toFixed(3), +m.d[1].toFixed(3), +m.d[2].toFixed(3)]);
        break;
      }
      case 'tf': { // shell impact
        const t = this.tanks[p.inTank] || this.tanks.find((k) => k.shellPending && k.team === p.team && now - k.lastFire < 8 && Math.hypot(k.x - p.x, k.z - p.z) < 12);
        if (!t || !t.shellPending || !fin3(m.e)) break;
        t.shellPending = false;
        if (Math.hypot(m.e[0] - t.x, m.e[2] - t.z) > 900) break;
        const c = WEAPONS.tankCannon;
        this.explode(m.e[0], m.e[1], m.e[2], c.radius, c.damage, p, 'cannon', Number.isInteger(m.th) ? m.th : -1, c.tankDamage, c.nearTankDamage);
        break;
      }
      case 'win': { // the player went through a shutter bodily (climbing in or out)
        const g = this.world.windows[m.i];
        if (!g || !p.alive || Math.hypot(g.x - p.x, g.z - p.z) > 4) break;
        this.hitWindow(g.i, WINDOW_HP, 0, -0.1, p.x, p.z);
        break;
      }
      case 'ab': {
        if (!p.alive || p.inTank >= 0) break;
        if (m.a === 'dash') {
          if (now - p.cdDash < p.stats.dashCd - 0.5) break;
          p.cdDash = now; p.dashUntil = now + p.stats.dashTime + 0.7; p.dashSet.clear();
          this.events.push(['ab', p.id, 0]);
        } else if (m.a === 'jump') {
          if (now - p.cdJump < p.stats.superJumpCd - 0.5) break;
          p.cdJump = now; p.slamReady = now + 9;
          this.events.push(['ab', p.id, 1]);
        } else if (m.a === 'slam') {
          if (p.slamReady < now) break;
          p.slamReady = 0;
          this.events.push(['ab', p.id, 2]);
          const R = p.stats.slamRadius, dmg = p.stats.slamDamage;
          if (dmg <= 0) break;
          for (const s of this.list) {
            if (!s.alive || s.team === p.team || s.inTank >= 0) continue;
            const d = Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z);
            if (d < R) this.damageSoldier(s, dmg * (1 - 0.5 * (d / R)), p, 'slam', false);
          }
          for (const t of this.tanks) if (t.alive && t.team !== p.team && Math.hypot(t.x - p.x, t.z - p.z) < R) this.damageTank(t, dmg * 0.5, p);
        }
        break;
      }
      case 'mh': { // dash impact
        if (!p.alive || now > p.dashUntil || p.dashSet.size >= 10) break;
        const key = (m.tank ? 'T' : 'S') + m.id;
        if (p.dashSet.has(key)) break;
        p.dashSet.add(key);
        if (m.tank) { const t = this.tanks[m.id | 0]; if (t && t.alive && t.team !== p.team && Math.hypot(t.x - p.x, t.z - p.z) < 12) this.damageTank(t, p.stats.dashTankDamage, p); }
        else { const s = this.soldiers.get(m.id | 0); if (s && s.alive && s.team !== p.team && s.inTank < 0 && Math.hypot(s.x - p.x, s.z - p.z) < 9) this.damageSoldier(s, p.stats.dashDamage, p, 'dash', false); }
        break;
      }
      case 'enter': {
        const t = this.tanks[m.id | 0];
        if (!p.alive || p.inTank >= 0 || !t || !t.alive || t.team !== p.team || t.driver >= 0) break;
        if (Math.hypot(t.x - p.x, t.z - p.z) > TANK.enterRange + 2) break;
        t.driver = p.id; p.inTank = t.id; p.shield = false; t.lastUsedT = now;
        crushReset(t);
        p.outbox.push(['tk', t.id]);
        break;
      }
      case 'exit': {
        if (p.inTank < 0) break;
        const t = this.tanks[p.inTank];
        if (t) { t.driver = -1; t.lastUsedT = now; }
        p.inTank = -1;
        p.outbox.push(['tk', -1]);
        break;
      }
      case 'talent':
        if (typeof m.node === 'string' && this.profiles.learn(p.profile, p.hero, m.node)) { this.recalcStats(p); this.sendProfile(p); }
        break;
      case 'respec':
        this.profiles.respec(p.profile, p.hero); this.recalcStats(p); this.sendProfile(p);
        break;
      case 'ping':
        p.conn.sendText(JSON.stringify({ t: 'pong', c: m.c, s: Math.round(now * 1000) }));
        break;
    }
  }

  // ------------------------------------------------------------------ simulation step
  tick(dt) {
    this.time += dt;
    const now = this.time, w = this.world;
    // every dawn the village is put back in order: panes replaced, doors rehung
    { const ph = this.dayPhase(); if (ph < (this.lastPhase ?? ph)) { w.resetFittings(); this.doorHp = null; this.winHp = null; this.events.push(['fr']); } this.lastPhase = ph; }

    for (const p of this.players.values()) {
      if (!p.alive) { if (now >= p.respawnAt) this.spawnPlayer(p); continue; }
      const st = p.stats;
      if (this.shieldActive(p)) { p.shieldEnergy -= st.shieldDrain * dt; if (p.shieldEnergy <= 0) { p.shieldEnergy = 0; p.shieldBroken = true; p.shieldOffT = now; this.events.push(['sb', p.id]); } }
      else if (!p.shield || p.shieldBroken) {
        if (now - p.shieldOffT > st.shieldRegenDelay) p.shieldEnergy = Math.min(st.shieldEnergy, p.shieldEnergy + st.shieldRegen * dt);
        if (p.shieldBroken && p.shieldEnergy >= 25) p.shieldBroken = false;
      }
      if (p.hp < p.maxHp && now - p.lastDamageT > st.regenDelay) p.hp = Math.min(p.maxHp, p.hp + st.regenRate * dt);
    }

    for (const n of this.npcs) {
      if (!n.alive) { if (now >= n.respawnAt) spawnNpc(this, n); continue; }
      updateNpc(this, n, dt);
    }
    // keep NPCs from stacking on top of each other
    const N = this.npcs;
    for (let i = 0; i < N.length; i++) {
      const a = N[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < N.length; j++) {
        const b = N[j];
        if (!b.alive) continue;
        const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
        if (d2 < 0.81 && d2 > 1e-6) { const d = Math.sqrt(d2), k = ((0.9 - d) / d) * 0.5; a.x -= dx * k; a.z -= dz * k; b.x += dx * k; b.z += dz * k; }
      }
    }

    for (const t of this.tanks) {
      if (!t.alive) {
        // redeploy in its own bay of the supply depot; wait (a little) while another tank is parked on the bay
        if (now >= t.respawnAt && (now >= t.respawnAt + TANK.bayWait || !this.tanks.some((k) => k !== t && k.alive && Math.hypot(k.x - t.home.x, k.z - t.home.z) < TANK.radius * 2))) {
          Object.assign(t, { x: t.home.x, z: t.home.z, y: w.surfaceAt(t.home.x, t.home.z), yaw: t.home.yaw, turretYaw: t.home.yaw, gunPitch: 0, hp: t.maxHp, alive: true, driver: -1, lastUsedT: now });
          this.events.push(['tr', t.id]);
        }
        continue;
      }
      if (t.driver >= 0) { if (!this.soldiers.has(t.driver)) t.driver = -1; else tankCrush(this, t, dt); continue; }   // a driven tank runs soldiers over (server/crush.js)
      if (t.hp < t.maxHp && now - t.lastDamageT > 15) t.hp = Math.min(t.maxHp, t.hp + 12 * dt);
      if (now - t.lastUsedT > TANK.abandonReset && Math.hypot(t.x - t.home.x, t.z - t.home.z) > 8 && !this.tanks.some((k) => k !== t && k.alive && Math.hypot(k.x - t.home.x, k.z - t.home.z) < TANK.radius * 2)) Object.assign(t, { x: t.home.x, z: t.home.z, y: w.surfaceAt(t.home.x, t.home.z), yaw: t.home.yaw, turretYaw: t.home.yaw, hp: t.maxHp });
    }

    if (this.grenades.length) {
      this.grenades = this.grenades.filter((g) => {
        if (now < g.at) return true;
        this.explode(g.x, g.y + 0.3, g.z, NPC.grenadeRadius, NPC.grenadeDamage, g.from, 'grenade');
        for (const t of this.tanks) if (t.alive && t.team !== g.from.team && Math.hypot(t.x - g.x, t.z - g.z) < 5.5) this.damageTank(t, NPC.grenadeTankDamage, g.from);
        return false;
      });
    }

    this.broadcast();
  }

  broadcast() {
    const now = this.time;
    if (!this.players.size) { this.events.length = 0; return; }
    for (const s of this.list) {
      s.flags = (s.alive ? FLAG.ALIVE : 0) | (s.crouch ? FLAG.CROUCH : 0) | (s.sprint ? FLAG.SPRINT : 0) | (this.shieldActive(s) ? FLAG.SHIELD : 0) |
        (now - s.fireT < 0.22 ? FLAG.FIRING : 0) | (s.inTank >= 0 ? FLAG.INTANK : 0) | (s.isPlayer ? FLAG.HERO : 0) | (now < s.protectUntil ? FLAG.PROTECTED : 0);
      s.info = s.team | (s.isPlayer ? INFO.PLAYER : 0) | (s.ads ? INFO.ADS : 0) | (s.kindBits | 0);   // kindBits: which hero / deployable (shared/heroes.js)
    }
    for (const t of this.tanks) { t.flags = (t.alive ? 1 : 0) | (t.team << 1) | (t.driver >= 0 ? 4 : 0); t.respawn = t.alive ? 0 : clamp(Math.ceil(t.respawnAt - now), 0, 255); }
    const body = encodeBody(this.list, this.tanks);
    const ms = Math.round(now * 1000);
    const evJson = this.events.length ? JSON.stringify(this.events) : null;
    let rosterJson = null;
    if (now >= this.rosterT) { this.rosterT = now + 1; rosterJson = JSON.stringify(this.roster()); }
    for (const p of this.players.values()) {
      const c = p.conn;
      if (!c.open) continue;
      if (c.backlog > 256 * 1024) { p.outbox.length = 0; continue; } // slow client: drop this frame
      c.sendBinary(encodeSnapshot(ms, p, this.list.length, this.tanks.length, body));
      if (evJson || p.outbox.length) {
        c.sendText(p.outbox.length
          ? '{"t":"ev","e":' + (evJson ? evJson.slice(0, -1) + ',' + JSON.stringify(p.outbox).slice(1) : JSON.stringify(p.outbox)) + '}'
          : '{"t":"ev","e":' + evJson + '}');
        p.outbox.length = 0;
      }
      if (rosterJson) c.sendText(rosterJson);
    }
    this.events.length = 0;
  }
}
