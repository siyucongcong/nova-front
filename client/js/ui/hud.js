// In-game HUD: vitals, ammo, abilities, compass, minimap, kill feed, markers, scoreboard.
import { TEAMS, FLAG, NPC_ID_BASE, TANK, HEROES, WEAPONS, xpForLevel, MAX_LEVEL } from '/shared/config.js';
import { KILL_LABEL } from '/shared/heroes.js';
import { WORLD, roadZ } from '/shared/world.js';
import { clockOf } from '../gfx/environment.js';
import { clamp } from '/shared/util.js';
import { AbilityBar } from './abilities.js';
import { sides, SIDE } from '../sides.js';

const $ = (id) => document.getElementById(id);
const WEAPON_LABEL = { rifle: '步枪', npc: '步枪', reflect: '盾反', dash: '突进', slam: '冲击波', cannon: '主炮', tankMG: '机枪', grenade: '手雷', knife: '匕首', crush: '坦克碾压' };
Object.assign(WEAPON_LABEL, KILL_LABEL);      // the other heroes' weapons and abilities
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// What each ability is doing, keyed by ability id, in the shape the ability bar paints (fields: ui/abilities.js). This one reads the
// vanguard's values out of the frame data; a hero whose own code passes `abilities` (and `hero`) in the frame data replaces it.
const abilityStates = (d) => ({
  shield: { active: d.shieldUp, blocked: d.broken, meter: d.shield / d.shieldMax, need: d.broken ? 25 / d.shieldMax : undefined },   // a broken shield comes back at 25 energy (player.js)
  dash: { cd: d.cdDash, cdMax: d.cdDashMax, active: d.dashing },
  jump: { cd: d.cdJump, cdMax: d.cdJumpMax, active: d.superAir },
  knife: { cd: d.cdKnife, cdMax: 1, active: d.knifing },                                   // cdKnife is already a 0..1 share of the knife's cooldown (main.js)
});

export class Hud {
  constructor(game) {
    this.g = game;
    this.abil = new AbilityBar($('abilities'), { input: game.input, dock: $('ammo') }); this.abil.setHero('vanguard');   // slots come from HEROES[hero].abilities
    this.el = $('hud'); this.hitT = 0; this.dmgV = 0; this.bannerT = 0; this.hpShown = -1; this.ammoShown = -1; this.magShown = -1; this.tags = new Map(); this.bayRows = new Map(); this.bayTags = new Map(); this.mmT = 0; this.sbT = 0;
    // compass tape: 4 px per degree, three turns so it can wrap seamlessly
    const tape = $('compass-tape'), names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    let h = '';
    for (let d = -360; d <= 720; d += 15) {
      const x = d * 4, m = ((d % 360) + 360) % 360;
      h += `<i class="${m % 45 === 0 ? 'maj' : ''}" style="left:${x}px"></i>`;
      h += names[m] !== undefined ? `<b style="left:${x}px">${names[m]}</b>` : `<b class="sm" style="left:${x}px">${m}</b>`;
    }
    tape.innerHTML = h + '<b class="base t0" id="cb0">A</b><b class="base t1" id="cb1">C</b>';
    this.tape = tape; this.cb = [$('cb0'), $('cb1')];
    this.mm = $('minimap').getContext('2d');
    this.resLabel = document.querySelector('#vitals .bar.sh span');      // the bar under the health: shield energy, or the hero's own resource
    this._buildMap();
  }

  /** key caps on the ability bar show whatever the player bound (settings → 按键); the bar itself keeps asking for the default keys */
  keyLabels() { this.abil.keysChanged(); }
  show(v) { this.el.classList.toggle('hidden', !v); if (v) this.keyLabels(); }
  setMode(tank) { $('tank-hud').classList.toggle('hidden', !tank); $('ammo').classList.toggle('hidden', tank); $('abilities').classList.toggle('hidden', tank); $('crosshair').style.display = tank ? 'none' : ''; $('tank-reticle').style.display = tank ? 'block' : 'none'; }

  _buildMap() {
    const w = this.g.world, S = 2, c = document.createElement('canvas');
    c.width = WORLD.W * S; c.height = WORLD.D * S;
    const g = c.getContext('2d'), X = (x) => (x + WORLD.HW) * S, Z = (z) => (z + WORLD.HD) * S;
    g.fillStyle = w.water ? '#22262a' : '#1a2419'; g.fillRect(0, 0, c.width, c.height);
    if (w.water) { g.fillStyle = '#1d3a4c'; g.fillRect(0, Z(w.water.z), c.width, c.height); g.fillStyle = 'rgba(58,92,52,0.85)'; for (const [a, b] of w.lawns || []) g.fillRect(X(a), Z(19.6), (b - a) * S, 8.8 * S); }
    g.fillStyle = 'rgba(30,58,30,0.9)';
    for (const t of w.trees) g.fillRect(X(t.x) - 3, Z(t.z) - 3, 6, 6);
    g.strokeStyle = 'rgba(160,140,104,0.6)'; g.lineJoin = g.lineCap = 'round';
    for (const r of w.roads || []) { g.lineWidth = r.w * 2 * S; g.beginPath(); r.pts.forEach((p, i) => (i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1])))); g.stroke(); }
    if (!w.water) { g.fillStyle = 'rgba(150,146,138,0.75)'; g.beginPath(); g.arc(X(0), Z(0), 17 * S, 0, 7); g.fill(); g.fillStyle = '#5d7a6c'; g.beginPath(); g.arc(X(0), Z(0), 5 * S, 0, 7); g.fill(); }
    else { g.fillStyle = '#8c7a5c'; for (const p of w.pieces) if (p.m === 'planks' && p.y < 0.4 && p.sx > 10) g.fillRect(X(p.x - p.sx / 2), Z(p.z - p.sz / 2), p.sx * S, p.sz * S); for (const cx of [-58, 2, 60]) g.fillRect(X(cx - 1.6), Z(36), 3.2 * S, 9.4 * S); }
    g.strokeStyle = '#6d5a40'; g.lineWidth = 5; g.lineJoin = 'round';
    for (const tr of w.trenches) { g.beginPath(); tr.pts.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z)))); g.stroke(); }
    g.fillStyle = '#7a7f84'; for (const r of w.rocks) { g.beginPath(); g.arc(X(r.x), Z(r.z), r.r * S, 0, 7); g.fill(); }
    const BC = { church: '#d9d4c6', tower: '#f0ead8', inn: '#d2b070', barn: '#8a6a48', cabin: '#9a7a52', shed: '#6f5a44', mill: '#e0dccf', townhouse: '#e6dccb', shop: '#cfc7b4', workshop: '#a0604c', bank: '#c9c4b6', customs: '#d6d0c0', club: '#e2d8be', hotel: '#b5604e', deco: '#b9b4a6', block: '#a9a498' };
    for (const b of w.buildings) { if (w.water && (b.kind === 'shop' || b.kind === 'lilong')) { g.fillStyle = b.kind === 'shop' ? '#6f675c' : '#77705f'; g.fillRect(X(b.x - b.w / 2), Z(b.z - b.d / 2), b.w * S, b.d * S); continue; } g.save(); g.translate(X(b.x), Z(b.z)); g.rotate(-b.yaw); g.fillStyle = BC[b.kind] || '#b9a98c'; g.fillRect((-b.w / 2) * S, (-b.d / 2) * S, b.w * S, b.d * S); g.strokeStyle = 'rgba(20,24,20,0.7)'; g.lineWidth = 1.5; g.strokeRect((-b.w / 2) * S, (-b.d / 2) * S, b.w * S, b.d * S); g.restore(); }
    // (the ring round each base is drawn every frame in _minimap: green for the player's own base, red for the other one)
    // tank supply depot: the two bays and the tracks that run from them onto the main street
    for (const b of w.bases) {
      const dp = b.depot || { w: 4.7, l: 9.2, tracks: [] };
      g.strokeStyle = 'rgba(128,104,70,0.8)'; g.lineWidth = 3.6 * S; g.lineCap = 'round';
      for (const [a, q] of dp.tracks) { g.beginPath(); g.moveTo(X(a[0]), Z(a[1])); g.lineTo(X(q[0]), Z(q[1])); g.stroke(); }
      for (const p of b.tankPads) { g.save(); g.translate(X(p.x), Z(p.z)); g.rotate(-p.yaw); g.fillStyle = '#8d9296'; g.fillRect((-dp.w / 2) * S, (-dp.l / 2) * S, dp.w * S, dp.l * S); g.strokeStyle = '#d9a520'; g.lineWidth = 1.5; g.strokeRect((-dp.w / 2) * S, (-dp.l / 2) * S, dp.w * S, dp.l * S); g.restore(); }
    }
    this.map = c; this.mapS = S;
  }

  // ---- transient feedback
  hitmarker(head, kill) { const e = $('hitmarker'); e.className = kill ? 'kill' : head ? 'head' : ''; this.hitT = kill ? 0.45 : 0.16; }
  damage(amount) { this.dmgV = Math.min(1, this.dmgV + 0.22 + amount / 100); }      // red vignette; the directional cues are in feedback.js
  feed(killer, kt, victim, vt, weapon, hs, mine) {
    const f = $('feed'), d = document.createElement('div');
    d.className = 'fl' + (mine ? ' me' : '');
    d.innerHTML = `<span class="t${kt}">${esc(killer)}</span><em>${WEAPON_LABEL[weapon] || weapon}${hs ? ' · 爆头' : ''}</em><span class="t${vt}">${esc(victim)}</span>`;
    f.appendChild(d);
    while (f.children.length > 6) f.removeChild(f.firstChild);
    setTimeout(() => d.classList.add('out'), 5200); setTimeout(() => d.remove(), 5800);
  }
  banner(main, sub, dur = 2.6) { $('banner-main').textContent = main; $('banner-sub').textContent = sub || ''; $('banner').classList.add('on'); this.bannerT = dur; }
  prompt(text, key = 'G') { const p = $('prompt'); if (!text) { p.classList.remove('on'); return; } $('prompt-text').textContent = text; $('prompt-key').textContent = key; p.classList.add('on'); }
  tankReticle(nx, ny) { const e = $('tank-reticle'); if (nx > 2) { e.style.opacity = 0; return; } e.style.opacity = 1; e.style.transform = `translate(${((nx + 1) / 2) * innerWidth}px, ${((1 - ny) / 2) * innerHeight}px)`; }
  death(show, by, frac, sec) {
    if (show && this.bannerT > 0) { this.bannerT = 0; $('banner').classList.remove('on'); }
    $('death').classList.toggle('hidden', !show);
    if (show) { if (by !== undefined) $('death-by').textContent = by; $('death-fill').style.width = `${clamp(frac, 0, 1) * 100}%`; $('death-sec').textContent = Math.max(0, Math.ceil(sec)); }
  }

  /** the local player's hero changed: name, weapon and ability slots */
  setHero(id) {
    const h = HEROES[id] || HEROES.vanguard, w = WEAPONS[h.weapon || 'rifle'];
    $('hero-name').textContent = h.name; $('weapon-name').textContent = w ? w.name : '';
    this.abil.setHero(h.id); this.ammoShown = -1; this.resShown = '';
  }
  setProfile(p) {
    this.profile = p;
    $('hero-lv').textContent = 'LV ' + p.level;
    $('xp-fill').style.width = `${p.level >= MAX_LEVEL ? 100 : (p.xp / xpForLevel(p.level)) * 100}%`;
    $('xp-text').textContent = `${p.xp} / ${xpForLevel(p.level)} XP${p.points ? `   ·   ${p.points} 技能点可用 [T]` : ''}`;
  }
  setRoom(code) { $('room-code').textContent = code; $('sb-room').textContent = '房间 ' + code; }
  /** the player's team is known (sides.js): the compass tabs of the two bases and the scoreboard headings say whose they are */
  setSide() {
    this.cb.forEach((el, t) => { el.textContent = sides.label(t); });
    for (const s of [0, 1]) { const t = s ? 1 - sides.team : sides.team; $('sb-n' + s).textContent = `${sides.label(t)} · ${TEAMS[t].name} ${TEAMS[t].tag}`; }
  }

  scoreboard(show) {
    $('scoreboard').classList.toggle('hidden', !show);
    if (!show) return;
    const net = this.g.net, rows = [[], []];
    for (const p of net.roster.values()) rows[p.t].push(p);
    for (const s of [0, 1]) {                 // s: column (0 = own side, on the left; 1 = the other side), t: the team shown in it
      const t = s ? 1 - net.team : net.team;
      rows[t].sort((a, b) => b.s - a.s);
      $('sb-t' + s).innerHTML = '<tr><th>玩家</th><th>角色</th><th>等级</th><th>击杀</th><th>阵亡</th><th>得分</th></tr>' + (rows[t].map((p) => `<tr class="${p.id === net.id ? 'me' : ''}"><td>${esc(p.n)}</td><td>${(HEROES[p.h] || HEROES.vanguard).name}</td><td>${p.l}</td><td>${p.k}</td><td>${p.d}</td><td>${p.s}</td></tr>`).join('') || '<tr><td colspan="6" style="color:var(--faint)">暂无玩家 — 仅 NPC 步兵</td></tr>');
      $('sb-k' + s).textContent = net.teamKills[t];
    }
  }

  // ---- per-frame
  update(dt, d) {
    const net = this.g.net;
    // vitals
    const hp = Math.max(0, Math.round(d.hp));
    if (hp !== this.hpShown || d.maxHp !== this.maxShown) {
      this.hpShown = hp; this.maxShown = d.maxHp;
      const k = clamp(hp / d.maxHp, 0, 1);
      $('hp-fill').style.transform = `scaleX(${k})`; $('hp-ghost').style.transform = `scaleX(${k})`; $('hp-num').textContent = hp;
      $('vitals').classList.toggle('low', k < 0.3);
    }
    const res = d.resource, label = res ? res.label : '护盾能量';
    $('sh-fill').style.transform = `scaleX(${clamp(res ? res.v : d.shieldMax > 0 ? d.shield / d.shieldMax : 0, 0, 1)})`;
    if (label !== this.resShown) { this.resShown = label; this.resLabel.textContent = label; }
    $('vitals').classList.toggle('broken', res ? !!res.warn : d.broken); $('vitals').classList.toggle('hot', !!(res && res.hot));
    this.dmgV = Math.max(0, this.dmgV - dt * 0.9);
    const low = d.alive ? clamp(1 - d.hp / d.maxHp / 0.35, 0, 1) * (0.35 + 0.15 * Math.sin(this.g.time * 5)) : 0;
    $('fx-damage').style.opacity = Math.max(this.dmgV, low).toFixed(3);
    $('fx-shield').style.opacity = d.shieldUp ? 0.8 : 0;
    this.g.gfx.grade.uniforms.uDamage.value = this.dmgV * 0.6; this.g.gfx.grade.uniforms.uDesat.value = d.alive ? low * 0.6 : 0.85;
    // ammo
    if (!d.tank) {
      if (d.ammo !== this.ammoShown || d.mag !== this.magShown) {
        this.ammoShown = d.ammo; this.magShown = d.mag;
        $('ammo-n').textContent = d.ammo; $('ammo-max').textContent = '/ ' + d.mag;
        const per = d.mag > 40 ? 10 : 1;            // a belt of 150 is counted in tens
        let h = ''; for (let i = 0; i < Math.ceil(d.mag / per); i++) h += `<i class="${i < Math.ceil(d.ammo / per) ? '' : 'off'}"></i>`;
        $('ammo-pips').innerHTML = h; $('ammo').classList.toggle('low', d.ammo <= d.mag * 0.25);
      }
      this._flag('nogun', !!d.noGun, (v) => $('ammo').classList.toggle('nogun', v));      // claws, or flying a drone: no magazine to show
      const st = $('ammo-status');
      st.textContent = d.reloading ? '换弹中' : d.ammo === 0 ? '弹匣已空 [R]' : d.ammo <= d.mag * 0.25 ? '弹药不足' : '';
      st.classList.toggle('urgent', d.ammo === 0 && !d.reloading);
      // crosshair
      const ch = $('crosshair');
      ch.classList.toggle('off', (d.ads && !d.cross) || !d.alive || !!d.hideCross);
      ch.classList.toggle('dotonly', d.sprint || d.shieldUp);   // hairs hidden, centre dot stays: a fixed point on screen steadies the eyes while running (rule lives in comfort.js)
      ch.style.setProperty('--gap', `${Math.round(4 + d.spread * 5.2)}px`);
      // abilities
      if (d.hero && d.hero !== this.abil.hero) this.abil.setHero(d.hero);
      this.abil.update(dt, d.abilities || abilityStates(d));
    } else {
      $('tank-hp').style.transform = `scaleX(${clamp(d.tankHp, 0, 1)})`;
      $('tank-reload').style.transform = `scaleX(${1 - clamp(d.tankReload, 0, 1)})`;
      $('tank-reload-t').textContent = d.tankReload > 0 ? '装填中' : '主炮就绪';
      $('tank-dial-turret').setAttribute('transform', `rotate(${(-d.tankTurretRel * 180) / Math.PI})`);
      $('tank-dial').style.transform = `rotate(${((d.yaw - d.tankYaw) * 180) / Math.PI}deg)`;
    }
    $('fx-scope').style.opacity = d.tank ? d.zoom * 0.9 : 0;
    // hit marker + banner
    if (this.hitT > 0) { this.hitT -= dt; $('hitmarker').style.opacity = clamp(this.hitT * 8, 0, 1); } else $('hitmarker').style.opacity = 0;
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) $('banner').classList.remove('on'); }
    // compass
    const NO = this.g.world.north || 0, heading = (((-d.yaw * 180) / Math.PI + NO) % 360 + 360) % 360;
    this.tape.style.transform = `translateX(${-heading * 4}px)`;
    this.g.world.bases.forEach((b, i) => { const brg = ((Math.atan2(b.x - d.x, -(b.z - d.z)) * 180) / Math.PI + NO + 720) % 360; let rel = brg - heading; rel = ((rel + 540) % 360) - 180; this.cb[i].style.left = `${(heading + rel) * 4}px`; this.cb[i].style.top = '16px'; });
    $('kills0').textContent = net.teamKills[net.team]; $('kills1').textContent = net.teamKills[1 - net.team];      // own side on the left
    // slower widgets
    this.mmT -= dt;
    if (this.mmT <= 0) { this.mmT = 0.066; this._minimap(d); $('room-pop').textContent = `${net.roster.size}/20`; { const h = clockOf(this.g.phase ?? 0.2), hh = Math.floor(h), mm = Math.floor((h - hh) * 60 / 5) * 5; $('netstat').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · PING ${net.ping}ms`; } $('grid-ref').textContent = `SECTOR ${String.fromCharCode(65 + clamp(Math.floor((d.x + WORLD.HW) / 80), 0, 7))}${clamp(Math.floor((d.z + WORLD.HD) / 80), 0, 5) + 1}`; }
    this._tags(d); this._depot();
  }

  _flag(k, v, f) { if (this['f_' + k] !== v) { this['f_' + k] = v; f(v); } }

  _minimap(d) {
    const g = this.mm, W = 220, R = 95, sc = W / (R * 2), net = this.g.net, S = this.mapS, H = this.g.heroes;
    g.clearRect(0, 0, W, W);
    g.save(); g.beginPath(); g.rect(0, 0, W, W); g.clip();
    g.translate(W / 2, W / 2); g.rotate(d.yaw);
    g.drawImage(this.map, (d.x - R * 1.5 + WORLD.HW) * S, (d.z - R * 1.5 + WORLD.HD) * S, R * 3 * S, R * 3 * S, -R * 1.5 * sc, -R * 1.5 * sc, R * 3 * sc, R * 3 * sc);
    const dot = (x, z, col, r) => { g.fillStyle = col; g.beginPath(); g.arc((x - d.x) * sc, (z - d.z) * sc, r, 0, 7); g.fill(); g.stroke(); };
    for (const b of this.g.world.bases) { const col = sides.color(b.team); g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.arc((b.x - d.x) * sc, (b.z - d.z) * sc, 33 * sc, 0, 7); g.stroke(); g.fillStyle = col + '2b'; g.fill(); }
    for (const t of net.tanks.values()) {
      if (t.alive || t.team !== net.team) continue; // destroyed friendly tank: empty bay outline + seconds until it is back
      const h = this.bayOf(t); if (!h) continue;
      g.save(); g.translate((h.x - d.x) * sc, (h.z - d.z) * sc);
      g.save(); g.rotate(-h.yaw); g.setLineDash([3, 2]); g.strokeStyle = '#ffb347'; g.lineWidth = 1.3; g.strokeRect(-3.5, -5.5, 7, 11); g.restore();
      const side = t.bay ? -12 : 12; g.translate(Math.cos(h.yaw) * side, -Math.sin(h.yaw) * side); // the two labels fan out sideways so they never overprint
      g.rotate(-d.yaw); g.font = '700 11px Consolas, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3; g.strokeStyle = 'rgba(5,8,11,0.9)'; g.fillStyle = '#ffb347';
      const s = t.respawn > 0 ? String(t.respawn) : '…'; g.strokeText(s, 0, 0.5); g.fillText(s, 0, 0.5); g.restore();
    }
    for (const t of net.tanks.values()) { if (!t.alive) continue; const ts = this.g.tankState(t); g.save(); g.translate((ts.x - d.x) * sc, (ts.z - d.z) * sc); g.rotate(-ts.yaw); g.fillStyle = sides.color(t.team); g.fillRect(-3.5, -5.5, 7, 11); g.strokeStyle = 'rgba(5,8,11,0.8)'; g.lineWidth = 1; g.strokeRect(-3.5, -5.5, 7, 11); g.restore(); }
    g.strokeStyle = 'rgba(5,8,11,0.7)'; g.lineWidth = 1;      // a dark rim keeps the green dots readable on grass
    for (const e of net.soldiers.values()) {
      if (e.id === net.id || !(e.flags & FLAG.ALIVE) || e.flags & FLAG.INTANK) continue;
      const friendly = e.team === net.team, dist = Math.hypot(e.x - d.x, e.z - d.z);
      if (dist > R * 1.45) continue;
      if (friendly) dot(e.x, e.z, e.isPlayer ? '#ffffff' : SIDE.ally, e.kind >= 6 ? 1.7 : e.isPlayer ? 3.2 : 2.3);
      else if (H.hidden(e)) continue;                                           // under a cloak
      else if (H.spotted(e) || e.flags & FLAG.FIRING || dist < 22 || this.g.time - e.lastHit < 3) dot(e.x, e.z, SIDE.foe, e.kind >= 6 ? 2 : 2.6); // enemies only when they reveal themselves (or stand in a beacon's light)
    }
    g.restore();
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(W / 2, W / 2 - 7); g.lineTo(W / 2 + 5, W / 2 + 5); g.lineTo(W / 2, W / 2 + 2); g.lineTo(W / 2 - 5, W / 2 + 5); g.fill();
  }

  /** home bay of a tank in the supply depot: { x, y, z, yaw } */
  bayOf(t) {
    if (t.bayPos === undefined) {
      const w = this.g.world, b = w.bases.find((k) => k.team === t.team), p = b && b.tankPads[t.bay];
      const x = t.home ? t.home[0] : p ? p.x : null, z = t.home ? t.home[1] : p ? p.z : null;
      t.bayPos = x === null ? null : { x, z, y: w.surfaceAt(x, z), yaw: p ? p.yaw : 0 };
    }
    return t.bayPos;
  }

  // supply-depot panel under the minimap: one line per destroyed friendly tank with the time left until it is redeployed
  _depot() {
    const net = this.g.net, rows = this.bayRows, box = $('depot-rows'), now = performance.now() / 1000;
    if (!box) return;
    for (const t of net.tanks.values()) {
      if (t.team !== net.team) continue;
      let r = rows.get(t.id);
      if (!t.alive && (!r || r.t !== t)) {
        if (r) r.el.remove();
        const el = document.createElement('div'); el.className = 'dp-row'; el.innerHTML = '<b></b><span></span><em></em><i><u></u></i>';
        el.firstChild.textContent = `${t.bay + 1} 号车位`;
        r = { t, el, total: TANK.respawn, shown: -1, readyAt: 0 }; rows.set(t.id, r);
        let before = null; for (const k of rows.values()) if (k !== r && k.t.bay > t.bay) before = k.el;
        box.insertBefore(el, before);
      }
      if (!r) continue;
      if (!t.alive) {
        r.readyAt = 0; r.total = Math.max(r.total, t.respawn);
        if (r.shown !== t.respawn) {
          r.shown = t.respawn; r.el.className = 'dp-row';
          r.el.children[1].textContent = t.respawn > 0 ? '坦克补给中' : '车位被占用';
          r.el.children[2].textContent = t.respawn > 0 ? mmss(t.respawn) : '等待';
          r.el.querySelector('u').style.width = `${clamp(1 - (t.respawn - 1) / r.total, 0, 1) * 100}%`;
        }
      } else if (!r.readyAt) {
        r.readyAt = now + 5; r.shown = -1; r.el.className = 'dp-row ready'; r.el.children[1].textContent = '坦克已就绪'; r.el.children[2].textContent = '✓'; r.el.querySelector('u').style.width = '100%';
      }
    }
    for (const [id, r] of rows) if (net.tanks.get(id) !== r.t || r.t.team !== net.team || (r.readyAt && now > r.readyAt)) { r.el.remove(); rows.delete(id); }
    $('depot').classList.toggle('on', rows.size > 0);
  }

  // name tags for nearby players (NPC allies get a small chevron drawn in 3D by the marker layer in main.js)
  _tags(d) {
    const net = this.g.net, cam = this.g.gfx.camera, v = this.g.tmpV, used = new Set(), W = innerWidth, H = innerHeight;
    for (const e of net.soldiers.values()) {
      if (!e.isPlayer || e.id === net.id || !(e.flags & FLAG.ALIVE) || e.flags & FLAG.INTANK || this.g.heroes.hidden(e)) continue;
      const friendly = e.team === net.team, dist = Math.hypot(e.x - d.x, e.z - d.z);
      if (dist > (friendly ? 160 : 45)) continue;
      v.set(e.x, e.y + (e.flags & FLAG.CROUCH ? 1.55 : 2.05), e.z).project(cam);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
      if (!friendly && Math.hypot(v.x, v.y) > 0.22) continue; // enemy names only near the crosshair
      let t = this.tags.get(e.id);
      if (!t) { t = document.createElement('div'); t.innerHTML = '<span></span><i><u></u></i>'; $('markers').appendChild(t); this.tags.set(e.id, t); }
      t.className = `tag t${e.team}`; t.firstChild.textContent = net.nameOf(e.id); t.querySelector('u').style.width = `${e.hp * 100}%`;
      t.style.transform = `translate(${((v.x + 1) / 2) * W}px, ${((1 - v.y) / 2) * H}px) translate(-50%, -100%)`;
      used.add(e.id);
    }
    for (const [id, t] of this.tags) if (!used.has(id)) { t.remove(); this.tags.delete(id); }
    // countdown floating over the empty bay of a destroyed friendly tank
    for (const tk of net.tanks.values()) {
      let t = this.bayTags.get(tk.id), show = false;
      const h = !tk.alive && tk.team === net.team ? this.bayOf(tk) : null;
      if (h && Math.hypot(h.x - d.x, h.z - d.z) < 150) { v.set(h.x, h.y + 3.3, h.z).project(cam); show = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05; }
      if (!show) { if (t) { t.remove(); this.bayTags.delete(tk.id); } continue; }
      if (!t) { t = document.createElement('div'); t.className = 'bay-tag'; t.innerHTML = '<span></span><em></em><i><u></u></i>'; t.shown = -1; $('markers').appendChild(t); this.bayTags.set(tk.id, t); }
      if (t.shown !== tk.respawn) {
        t.shown = tk.respawn; t.firstChild.textContent = tk.respawn > 0 ? `${tk.bay + 1} 号车位 · 坦克补给中` : `${tk.bay + 1} 号车位 · 等待车位清空`;
        t.children[1].textContent = tk.respawn > 0 ? mmss(tk.respawn) : '— —'; t.querySelector('u').style.width = `${clamp(1 - (tk.respawn - 1) / Math.max(TANK.respawn, tk.respawn), 0, 1) * 100}%`;
      }
      t.style.transform = `translate(${((v.x + 1) / 2) * W}px, ${((1 - v.y) / 2) * H}px) translate(-50%, -100%)`;
    }
  }
}
