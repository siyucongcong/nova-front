// WebSocket client: join flow, snapshot buffering + interpolation, event dispatch.
import { decodeSnapshot, encodeInput } from '/shared/protocol.js';
import { FLAG, INFO, INTERP_DELAY, NPC_ID_BASE, NPC_NAMES } from '/shared/config.js';
import { lerp, lerpAngle } from '/shared/util.js';
import { INFO_KIND_SHIFT, INFO_ALT, DEVICE_ID_BASE, KIND } from '/shared/heroes.js';

export class Net {
  constructor() {
    this.ws = null; this.connected = false; this.joined = false;
    this.id = 0; this.team = 0; this.room = ''; this.token = localStorage.getItem('nf_token') || '';
    this.soldiers = new Map(); this.tanks = new Map(); this.roster = new Map(); this.teamKills = [0, 0];
    this.devs = new Map();          // turrets and drones seen so far (id -> { kind, team }): they are named in the kill feed after they are gone
    this.self = { hp: 1, maxHp: 1, shield: 100 };
    this.offset = null; this.serverTime = 0; this.ping = 0; this.lastSnapAt = 0; this.bytes = 0;
    this.on = {}; // welcome, error, close, events(list), profile, roster
    this._pingT = 0;
  }

  connect(room, name, hero) {
    return new Promise((resolve, reject) => {
      this.close();
      const ws = (this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`));
      ws.binaryType = 'arraybuffer';
      let settled = false;
      const fail = (msg) => { if (!settled) { settled = true; reject(new Error(msg)); } };
      ws.onopen = () => { this.connected = true; ws.send(JSON.stringify({ t: 'join', room: room || '', name, hero, token: this.token, map: this.map })); };
      ws.onerror = () => fail('无法连接服务器');
      ws.onclose = () => {
        const was = this.joined;
        this.connected = this.joined = false;
        fail('连接已断开');
        if (was && this.on.close) this.on.close();
      };
      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') { this.bytes += ev.data.byteLength; this._snapshot(ev.data); return; }
        this.bytes += ev.data.length;
        const m = JSON.parse(ev.data);
        switch (m.t) {
          case 'welcome':
            this.id = m.id; this.team = m.team; this.room = m.room; this.token = m.token; this.joined = true;
            localStorage.setItem('nf_token', m.token);
            this.soldiers.clear(); this.tanks.clear(); this.devs.clear(); this.offset = null;
            for (const t of m.tanks) this.tanks.set(t.id, { id: t.id, team: t.team, bay: t.bay ?? t.id % 2, home: t.home || null, buf: [], x: 0, y: 0, z: 0, yaw: 0, turretYaw: 0, gunPitch: 0, hp: 1, alive: true, driver: 0, respawn: 0 });
            this.day = { p: m.day ?? 0.2, len: m.dayLen || 780, t: performance.now() };
            this._roster(m.roster);
            settled = true; resolve(m);
            break;
          case 'error': fail(m.msg); ws.close(); break;
          case 'ev': if (this.on.events) this.on.events(m.e); break;
          case 'roster': this._roster(m); if (this.on.roster) this.on.roster(); break;
          case 'profile': if (this.on.profile) this.on.profile(m.profile); break;
          case 'pong': this.ping = Math.round(performance.now() - m.c); break;
        }
      };
    });
  }

  close() { if (this.ws) { this.ws.onclose = null; try { this.ws.close(); } catch { /* ignore */ } } this.ws = null; this.connected = this.joined = false; }
  send(obj) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  sendInput(p, tank) { if (this.ws && this.ws.readyState === 1) this.ws.send(encodeInput(p, tank)); }

  /** time of day shared by everyone in the room: 0 = sunrise … 1 = next sunrise */
  dayPhase() { const d = this.day; return d ? (d.p + (performance.now() - d.t) / 1000 / d.len) % 1 : 0.2; }
  _roster(m) {
    if (m && m.day != null && this.day) { this.day.p = m.day; this.day.t = performance.now(); }
    this.roster.clear();
    for (const p of m.players) this.roster.set(p.id, p);
    this.teamKills = m.kills;
  }
  nameOf(id) {
    if (id >= DEVICE_ID_BASE) { const d = this.devs.get(id); return d && d.kind === KIND.DRONE ? '无人机' : '哨戒炮'; }
    if (id >= NPC_ID_BASE) return NPC_NAMES[(id - NPC_ID_BASE) % NPC_NAMES.length];
    const p = this.roster.get(id);
    return p ? p.n : '???';
  }
  teamOf(id) {
    const s = this.soldiers.get(id);
    if (s) return s.team;
    if (id >= DEVICE_ID_BASE) { const d = this.devs.get(id); return d ? d.team : 0; }
    const p = this.roster.get(id);
    return p ? p.t : id >= NPC_ID_BASE ? ((id - NPC_ID_BASE) < 20 ? 0 : 1) : 0;
  }

  _snapshot(buf) {
    const snap = decodeSnapshot(buf), now = performance.now();
    this.lastSnapAt = now;
    // server clock offset: track the smallest (least delayed) sample, drift slowly otherwise
    const off = now - snap.time;
    this.offset = this.offset === null ? off : off < this.offset ? off : this.offset + 0.02 * (off - this.offset);
    this.self.hp = snap.hp; this.self.maxHp = snap.maxHp; this.self.shield = snap.shield;
    const seen = new Set();
    for (const s of snap.soldiers) {
      seen.add(s.id);
      let e = this.soldiers.get(s.id);
      if (!e) { e = { id: s.id, buf: [], x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: 0, vx: 0, vz: 0, speed: 0, phase: Math.random() * 6, seed: (Math.random() * 1e6) | 0, crouchT: 0, wasAlive: false, dead: 99, lastHit: -99 }; this.soldiers.set(s.id, e); }
      e.team = s.info & INFO.TEAM; e.isPlayer = !!(s.info & INFO.PLAYER); e.ads = !!(s.info & INFO.ADS); e.flags = s.flags; e.hp = s.hp;
      e.kind = (s.info >> INFO_KIND_SHIFT) & 7; e.alt = !!(s.info & INFO_ALT);      // which hero (6 / 7: a turret, a drone) and its second look: shared/heroes.js
      if (s.id >= DEVICE_ID_BASE && !this.devs.has(s.id)) this.devs.set(s.id, { kind: e.kind, team: e.team });
      const last = e.buf[e.buf.length - 1];
      if (last && Math.hypot(s.x - last.x, s.z - last.z) > 12) e.buf.length = 0; // teleport (respawn): don't interpolate across it
      e.buf.push({ t: snap.time, x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pitch });
      if (e.buf.length > 12) e.buf.shift();
    }
    for (const id of this.soldiers.keys()) if (!seen.has(id)) this.soldiers.delete(id);
    for (const t of snap.tanks) {
      const e = this.tanks.get(t.id);
      if (!e) continue;
      e.alive = !!(t.flags & 1); e.team = (t.flags >> 1) & 1; e.occupied = !!(t.flags & 4); e.driver = t.driver; e.hp = t.hp; e.respawn = t.respawn; // seconds until redeployed at the depot (0 while alive)
      const last = e.buf[e.buf.length - 1];
      if (last && Math.hypot(t.x - last.x, t.z - last.z) > 15) e.buf.length = 0;
      e.buf.push({ t: snap.time, x: t.x, y: t.y, z: t.z, yaw: t.yaw, turretYaw: t.turretYaw, gunPitch: t.gunPitch });
      if (e.buf.length > 12) e.buf.shift();
    }
  }

  // Advance interpolation to "now - delay" on the server clock.
  update(dt) {
    if (!this.joined || this.offset === null) return;
    const now = performance.now();
    const rt = now - this.offset - INTERP_DELAY * 1000;
    this.serverTime = (now - this.offset) / 1000;
    for (const e of this.soldiers.values()) {
      const b = e.buf;
      if (!b.length) continue;
      const px = e.x, pz = e.z, py = e.y;
      sample(b, rt, e, false);
      if (dt > 0) { const vx = (e.x - px) / dt, vz = (e.z - pz) / dt; e.vx = lerp(e.vx, vx, 0.3); e.vz = lerp(e.vz, vz, 0.3); e.vy = lerp(e.vy || 0, (e.y - py) / dt, 0.35); e.speed = Math.min(12, Math.hypot(e.vx, e.vz)); }
      const alive = !!(e.flags & FLAG.ALIVE);
      if (alive) e.dead = -1; else if (e.wasAlive || e.dead < 0) e.dead = 0; else e.dead += dt;
      e.wasAlive = alive;
    }
    for (const e of this.tanks.values()) if (e.buf.length) sample(e.buf, rt, e, true);
    this._pingT -= dt;
    if (this._pingT <= 0) { this._pingT = 2; this.send({ t: 'ping', c: performance.now() }); }
  }
}

function sample(b, rt, out, tank) {
  let i = b.length - 1;
  while (i > 0 && b[i - 1].t > rt) i--;
  const a = b[Math.max(0, i - 1)], c = b[i];
  let k = c.t > a.t ? (rt - a.t) / (c.t - a.t) : 1;
  k = k < 0 ? 0 : k > 1.25 ? 1.25 : k; // allow a little extrapolation when a packet is late
  out.x = lerp(a.x, c.x, k); out.y = lerp(a.y, c.y, k); out.z = lerp(a.z, c.z, k); out.yaw = lerpAngle(a.yaw, c.yaw, Math.min(k, 1));
  if (tank) { out.turretYaw = lerpAngle(a.turretYaw, c.turretYaw, Math.min(k, 1)); out.gunPitch = lerp(a.gunPitch, c.gunPitch, Math.min(k, 1)); }
  else out.pitch = lerp(a.pitch, c.pitch, Math.min(k, 1));
}
