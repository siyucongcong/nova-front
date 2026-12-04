// Transient combat feedback layered over the HUD: kill confirmations, the multi-kill / kill-streak medal,
// incoming-damage cues, and battlefield announcements (human players joining, streaks, shut-downs).
import { KILL_LABEL } from '/shared/heroes.js';
import { TEAMS, NPC_ID_BASE } from '/shared/config.js';
import { clamp, wrapAngle } from '/shared/util.js';

const CHAIN_WINDOW = 5;   // seconds to land the next kill for it to count toward a multi-kill
const MULTI = [null, null, ['双杀', 'DOUBLE KILL'], ['三杀', 'TRIPLE KILL'], ['四杀', 'QUAD KILL'], ['五杀', 'PENTA KILL'], ['屠戮', 'RAMPAGE']];
// kills in one life: [count, name, sub]; past the last one every fifth kill repeats it
const STREAKS = [[3, '大杀特杀', 'KILLING SPREE'], [5, '势不可挡', 'UNSTOPPABLE'], [7, '主宰战场', 'DOMINATING'], [10, '超神', 'GODLIKE'], [15, '传奇', 'LEGENDARY']];
const WEAPON_TAG = { reflect: '盾反', dash: '突进', knife: '匕首', slam: '冲击波', cannon: '主炮', tankMG: '机枪', grenade: '手雷', crush: '坦克碾压' };
Object.assign(WEAPON_TAG, KILL_LABEL);       // the other heroes' weapons and abilities
const DIR_LIFE = 1.9;     // how long a "shot from over there" marker stays up

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const human = (id) => id > 0 && id < NPC_ID_BASE;
const milestone = (n) => { const i = STREAKS.findIndex((s) => s[0] === n), L = STREAKS.length - 1; return i >= 0 ? { i, name: STREAKS[i][1], en: STREAKS[i][2] } : n > STREAKS[L][0] && n % 5 === 0 ? { i: L, name: STREAKS[L][1], en: STREAKS[L][2] } : null; };
const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

const SKULL = '<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M12 1.8c-5 0-8.8 3.6-8.8 8.4 0 2.7 1.2 5 3.2 6.5v2.6c0 .6.5 1.1 1.1 1.1h1.3v-1.9h1.5v1.9h3.4v-1.9h1.5v1.9h1.3c.6 0 1.1-.5 1.1-1.1v-2.6c2-1.5 3.2-3.8 3.2-6.5 0-4.8-3.8-8.4-8.8-8.4zM8.3 13.6a2.3 2.3 0 1 1 0-4.6 2.3 2.3 0 0 1 0 4.6zm3.7 3.1-1.3-2.5h2.6zm3.7-3.1a2.3 2.3 0 1 1 0-4.6 2.3 2.3 0 0 1 0 4.6z"/></svg>';
const TANK_IC = '<svg viewBox="0 0 24 24"><path d="M2.5 15.5h19l-2.2 4.2H4.7zM6 11.2h9.4l1.6 3.2H4.6zM13.4 8h8.4v1.7h-8.4z"/></svg>';
const JOIN_IC = '<svg class="ic" viewBox="0 0 32 32"><circle cx="13" cy="10" r="5.2" fill="currentColor"/><path d="M3 27c0-6 4.5-9.6 10-9.6S23 21 23 27z" fill="currentColor"/><path d="M25 5v9M20.5 9.5h9" stroke="currentColor" stroke-width="2.6" fill="none"/></svg>';
const INFO_IC = '<svg class="ic" viewBox="0 0 32 32"><path d="M16 3l11 4.5v8.3c0 6.6-4.5 11-11 13.2C9.5 26.8 5 22.4 5 15.8V7.5z" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M16 9.5v9M16 21.5v2.2" stroke="currentColor" stroke-width="2.6"/></svg>';
// a crescent on the ring around the crosshair, drawn pointing up (= straight ahead); rotated toward whoever is shooting
const DIR_SVG = '<svg class="fb-dir" viewBox="-120 -120 240 240"><path d="M-53 -84.8A100 100 0 0 1 53 -84.8A230 230 0 0 0 -53 -84.8Z"/><path d="M-9.5 -103.5L0 -117L9.5 -103.5Z"/><path class="hi" d="M-46 -88.8A100 100 0 0 1 46 -88.8"/></svg>';

export class Feedback {
  constructor(game) {
    this.g = game;
    const hud = $('hud');
    // full-screen washes go under the HUD widgets, everything else on top of them
    const scr = document.createElement('div'); scr.id = 'fb-screen';
    scr.innerHTML = '<div id="fb-edges"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i></div><div id="fb-flash"></div><div id="fb-glow"></div>';
    hud.insertBefore(scr, $('markers'));
    const top = document.createElement('div'); top.id = 'fb';
    let sparks = ''; for (let i = 0; i < 10; i++) sparks += `<i class="sp" style="--a:${i * 36 + (i % 2) * 14}deg;--d:${4.9 + (i % 3) * 1.4}em"></i>`;
    top.innerHTML = `<div id="fb-dirs">${DIR_SVG.repeat(5)}</div><div id="fb-burst"></div><div id="fb-kills"></div>` +
      `<div id="fb-emblem"><div class="fb-title"><b></b><small></small></div><div class="fb-row"><div class="fb-chain">${'<i></i>'.repeat(5)}</div>` +
      `<div class="fb-badge"><i class="rays"></i><i class="shock"></i>${sparks}<i class="hex"></i>${SKULL}</div><div class="fb-streak"></div></div><div class="fb-timer"><u></u></div></div><div id="fb-ann"></div>`;
    hud.appendChild(top);
    this.edgeEl = [...scr.querySelectorAll('#fb-edges i')]; this.edge = [0, 0, 0, 0]; this.flashEl = $('fb-flash'); this.flash = 0; this.glow = $('fb-glow');
    this.dirs = [...top.querySelectorAll('.fb-dir')].map((el) => ({ el, t: 0, ang: 0, k: 1, pop: 0 }));
    this.em = $('fb-emblem'); this.titleEl = this.em.querySelector('.fb-title'); this.pips = [...this.em.querySelectorAll('.fb-chain i')]; this.timerEl = this.em.querySelector('.fb-timer u'); this.streakEl = this.em.querySelector('.fb-streak');
    this.lines = []; this.anns = []; this.annQ = []; this.pending = []; this.streaks = new Map(); this.known = new Map();
    this.chain = 0; this.chainT = 0; this.holdT = 0; this.emOn = false; this.beatT = 0; this.dmgNum = null;
  }

  /** Back to a clean slate. `joined`: a match has just started — remember who is already on the field. */
  reset(joined = false) {
    for (const l of this.lines) l.el.remove(); for (const a of this.anns) a.el.remove();
    this.lines.length = this.anns.length = this.annQ.length = this.pending.length = 0;
    this.streaks.clear(); this.known.clear(); this.chain = 0; this.chainT = this.holdT = 0; this.emOn = false; this.em.className = '';
    $('fb-burst').textContent = ''; this.spawned();
    if (!joined) return;
    const net = this.g.net, others = [];
    for (const p of net.roster.values()) { this.known.set(p.id, p); if (p.id !== net.id) others.push(p); }
    if (others.length) this.announce(`${INFO_IC}<div><small>战场情报 · 真人玩家</small><b>${others.length} 名真人玩家正在交战</b><em>${others.slice(0, 6).map((p) => `<span class="t${p.t}">${esc(p.n)}</span>`).join(' · ')}${others.length > 6 ? ' 等' : ''}</em></div>`, 'info', 2, 5, 1.2);
  }
  /** The local player is back on their feet: nothing from the last life should linger. */
  spawned() {
    for (const d of this.dirs) { d.t = 0; d.el.style.opacity = 0; }
    this.edge.fill(0); for (const e of this.edgeEl) e.style.opacity = 0;
    this.flash = 0; this.flashEl.style.opacity = 0;
    if (this.dmgNum) { this.dmgNum.el.remove(); this.dmgNum = null; }
    $('vitals').classList.remove('fb-hurt');
  }

  // ---------------------------------------------------------------- taking damage
  /** `amount` points of damage from someone standing at (ax, az) — the server sends our own position when nobody is to blame. */
  damage(amount, ax, az) {
    const { player, tankctl, audio, hud } = this.g, tank = tankctl.active, o = tank ? tankctl.s : player.pos;
    const dx = ax - o.x, dz = az - o.z, directed = Math.hypot(dx, dz) > 0.6, ang = Math.atan2(-dx, -dz);
    const rel = directed ? wrapAngle(ang - (tank ? tankctl.aimYaw : player.yaw)) : 0;      // 0 = dead ahead, + = from the left
    const k = clamp(0.55 + amount / 45, 0.6, 1.5), w = clamp(0.3 + amount / 60, 0.45, 1), sn = Math.sin(rel), cs = Math.cos(rel);      // marker size, wash strength
    if (directed) {
      let d = this.dirs.find((q) => q.t > 0 && Math.abs(wrapAngle(q.ang - ang)) < 0.3);      // more of the same burst: one marker, growing
      if (d) d.k = Math.min(1.5, Math.max(d.k, k) + 0.1);
      else { d = this.dirs[0]; for (const q of this.dirs) if (q.t < d.t) d = q; d.k = k; }
      d.ang = ang; d.t = DIR_LIFE; d.pop = 1;
      const E = this.edge; E[0] = Math.max(E[0], cs * w); E[1] = Math.max(E[1], -cs * w); E[2] = Math.max(E[2], sn * w); E[3] = Math.max(E[3], -sn * w);
    } else for (let i = 0; i < 4; i++) this.edge[i] = Math.max(this.edge[i], 0.55 * w);
    this.flash = Math.max(this.flash, 0.6 * w);
    hud.damage(amount);
    // health bar: jolt, and a running total of what this burst has cost
    const v = $('vitals'); restart(v, 'fb-hurt');
    let n = this.dmgNum;
    if (!n) { n = this.dmgNum = { el: document.createElement('b'), t: 0, sum: 0 }; n.el.className = 'fb-dmg'; v.appendChild(n.el); }
    n.sum += amount; n.t = 1.1; n.el.textContent = '−' + Math.round(n.sum); restart(n.el, 'go');
    audio.hurt(directed ? -sn * 0.8 : 0, k);
  }

  // ---------------------------------------------------------------- kills
  /** Somebody died. Keeps every human's streak; the local player's kills become kill lines and medals. */
  kill(kid, vid, weapon, hs) {
    const net = this.g.net, me = net.id, ended = this.streaks.get(vid) || 0;
    this.streaks.delete(vid);
    let n = 0;
    if (human(kid) && kid !== vid) { n = (this.streaks.get(kid) || 0) + 1; this.streaks.set(kid, n); }
    const shutdown = human(vid) && ended >= 3 && kid !== vid;
    const who = (id) => `<span class="t${net.teamOf(id)}">${esc(id ? net.nameOf(id) : '战场')}</span>`;
    if (kid === me && vid !== me) this._myKill(vid, weapon, hs, n, shutdown);
    else if (n) { const ms = milestone(n), ally = net.teamOf(kid) === net.team; if (ms) this.announce(`${SKULL}<div><small><u class="${ally ? 'ally' : 'foe'}">${ally ? '友军' : '敌方'}</u>${n} 连杀</small><b>${who(kid)} ${ms.name}</b></div>`, `t${net.teamOf(kid)}`, ally ? 2 : 3); }
    if (shutdown) {
      if (vid === me) this.announce(`${SKULL}<div><small>连杀终结</small><b>你的 ${ended} 连杀被 ${who(kid)} 终结</b></div>`, 'bad', 3);
      else if (kid === me) this.announce(`${SKULL}<div><small>终结</small><b>你终结了 ${who(vid)} 的 ${ended} 连杀</b></div>`, 'gold', -1);
      else this.announce(`${SKULL}<div><small>终结</small><b>${who(kid)} 终结了 ${who(vid)} 的 ${ended} 连杀</b></div>`, 'info', 2);
    }
    if (vid === me) { this.chain = 0; this.chainT = this.holdT = 0; }
  }

  _myKill(vid, weapon, hs, streak, shutdown) {
    const net = this.g.net, isPlayer = human(vid);
    this.chain = this.chainT > 0 ? this.chain + 1 : 1; this.chainT = CHAIN_WINDOW;
    const multi = MULTI[Math.min(this.chain, MULTI.length - 1)], ms = milestone(streak);
    const tier = clamp(Math.max(this.chain - 1, ms ? ms.i + 1 : 0, hs || isPlayer ? 1 : 0), 0, 4);
    let title = '', sub = '';
    if (multi) { title = multi[0]; sub = ms ? `${ms.name} · ${ms.en}` : multi[1]; }
    else if (ms) { title = ms.name; sub = ms.en; }
    else if (hs) { title = '爆头'; sub = 'HEADSHOT'; }
    else if (isPlayer) { title = '击杀玩家'; sub = 'PLAYER DOWN'; }
    const tags = (hs ? '<em class="hs">爆头</em>' : '') + (WEAPON_TAG[weapon] ? `<em>${WEAPON_TAG[weapon]}</em>` : '') + (shutdown ? '<em class="hs">终结</em>' : '');
    this._line(`${SKULL}<span class="k">${isPlayer ? '击杀玩家' : '击杀'}</span><b class="t${net.teamOf(vid)}">${esc(net.nameOf(vid))}</b>${tags}`, isPlayer ? 'pl' : '');
    this._burst(hs);
    this._medal(tier, title, sub, streak);
    this.g.audio.kill(this.chain, hs);
    if (multi || ms) this.g.audio.streak(tier);
  }
  /** An enemy tank went up by our hand (its driver, if any, is a kill of its own). */
  tankKill() {
    this._line(`${TANK_IC}<span class="k">摧毁坦克</span>`, 'pl');
    this._burst(false);
    this._medal(2, '摧毁坦克', 'TANK DESTROYED', this.streaks.get(this.g.net.id) || 0);
    this.g.audio.kill(Math.max(1, this.chain), false); this.g.audio.streak(2);
  }
  /** Experience just awarded: it belongs to the oldest kill line that is still waiting for its number. */
  xp(n) {
    const now = performance.now();
    while (this.pending.length && now - this.pending[0].at > 600) this.pending.shift();
    const p = this.pending.shift();
    if (p) p.el.querySelector('.xp').textContent = `+${n} XP`; else this._line('<span class="k">经验</span>', '', n);
  }

  _line(html, cls, xp = 0) {
    const el = document.createElement('div'), box = $('fb-kills');
    el.className = 'fb-kl ' + cls; el.innerHTML = `${html}<span class="xp">${xp ? `+${xp} XP` : ''}</span>`;
    box.appendChild(el);
    this.lines.push({ el, t: 2.9, out: false });
    if (!xp) this.pending.push({ el, at: performance.now() });
    while (this.lines.length > 4) this.lines.shift().el.remove();
  }
  _burst(hs) {
    const el = document.createElement('div');
    el.className = 'fb-x' + (hs ? ' hs' : ''); el.innerHTML = '<i class="ring"></i><i class="ring r2"></i><i class="tk" style="--a:45deg"></i><i class="tk" style="--a:135deg"></i><i class="tk" style="--a:225deg"></i><i class="tk" style="--a:315deg"></i>';
    $('fb-burst').appendChild(el); setTimeout(() => el.remove(), 700);
  }
  _medal(tier, title, sub, streak) {
    const em = this.em;
    em.className = `t${tier} on` + (title ? '' : ' plain'); this.emOn = true; this.holdT = 2.6;
    this.titleEl.firstChild.textContent = title; this.titleEl.lastChild.textContent = sub;
    this.pips.forEach((p, i) => { const on = i < this.chain; p.className = on ? (i === Math.min(this.chain, this.pips.length) - 1 ? 'on new' : 'on') : ''; });
    this.streakEl.innerHTML = streak >= 2 ? `<b>×${streak}</b><small>连杀</small>` : '';
    restart(em, 'pop');
    this.glow.className = `t${tier}`; restart(this.glow, 'go');
  }

  // ---------------------------------------------------------------- announcements
  /** Queue a line for the announcer strip under the scoreboard. sound: 0 ally arrives, 1 enemy arrives, 2 information, 3 warning, -1 silent. */
  announce(html, cls = '', sound = 2, dur = 4.2, wait = 0) { this.annQ.push({ html, cls, sound, dur, wait }); }
  /** The same from plain text: small kicker line, headline, optional detail. o: { cls: 'info' | 'gold' | 'bad' | 't0' | 't1', sound, dur, wait } */
  notice(kicker, main, sub = '', o = {}) { this.announce(`${INFO_IC}<div><small>${esc(kicker)}</small><b>${esc(main)}</b>${sub ? `<em>${esc(sub)}</em>` : ''}</div>`, o.cls || 'info', o.sound ?? 2, o.dur ?? 4.2, o.wait ?? 0); }
  /** The room's player list changed: say who (a real person, never an NPC) came and went. */
  roster() {
    const net = this.g.net, seen = new Map();
    for (const p of net.roster.values()) {
      seen.set(p.id, p);
      if (this.known.has(p.id) || p.id === net.id) continue;
      const ally = p.t === net.team, tm = TEAMS[p.t];
      this.announce(`${JOIN_IC}<div><small><u class="${ally ? 'ally' : 'foe'}">${ally ? '友军' : '敌方'}</u>真人玩家增援</small><b><span class="t${p.t}">${esc(p.n)}</span> 加入战斗</b><em>${tm.name} ${tm.tag} · LV ${p.l}</em></div>`, `t${p.t}`, ally ? 0 : 1, 4.8);
      this._feed(`<span class="t${p.t}">${esc(p.n)}</span><em>加入战斗</em>`);
    }
    for (const [id, p] of this.known) if (!seen.has(id) && id !== net.id) { this._feed(`<span class="t${p.t}">${esc(p.n)}</span><em>撤离战场</em>`); this.streaks.delete(id); }
    this.known = seen;
  }
  _feed(html) {
    const f = $('feed'), d = document.createElement('div');
    d.className = 'fl sys'; d.innerHTML = html; f.appendChild(d);
    while (f.children.length > 6) f.removeChild(f.firstChild);
    setTimeout(() => d.classList.add('out'), 6200); setTimeout(() => d.remove(), 6800);
  }

  // ---------------------------------------------------------------- per frame
  /** s: { yaw: view heading, alive, hp: health 0..1 } */
  update(dt, s) {
    for (const d of this.dirs) {
      if (d.t <= 0) continue;
      d.t -= dt; d.pop = Math.max(0, d.pop - dt * 7);
      if (d.t <= 0) { d.el.style.opacity = 0; continue; }
      d.el.style.opacity = clamp(d.t / 0.7, 0, 1).toFixed(3);
      d.el.style.transform = `rotate(${(-wrapAngle(d.ang - s.yaw) * 57.2958).toFixed(1)}deg) scale(${((0.86 + 0.16 * d.k) * (1 + d.pop * 0.28)).toFixed(3)})`;
    }
    for (let i = 0; i < 4; i++) if (this.edge[i] > 0) { this.edge[i] = Math.max(0, this.edge[i] - dt * 1.9); this.edgeEl[i].style.opacity = Math.min(1, this.edge[i]).toFixed(3); }
    if (this.flash > 0) { this.flash = Math.max(0, this.flash - dt * 4.2); this.flashEl.style.opacity = this.flash.toFixed(3); }
    if (this.dmgNum && (this.dmgNum.t -= dt) <= 0) { this.dmgNum.el.remove(); this.dmgNum = null; }
    // a heartbeat that quickens as health runs out
    if (s.alive && s.hp < 0.3) { if ((this.beatT -= dt) <= 0) { this.beatT = 0.6 + s.hp * 1.4; this.g.audio.heartbeat(1 - s.hp / 0.3); } } else this.beatT = 0.3;

    if (this.chainT > 0 && (this.chainT -= dt) <= 0) this.chain = 0;
    this.holdT -= dt;
    const on = this.chainT > 0 || this.holdT > 0;
    if (on !== this.emOn) { this.emOn = on; this.em.classList.toggle('on', on); }
    if (on) this.timerEl.style.transform = `scaleX(${clamp(this.chainT / CHAIN_WINDOW, 0, 1).toFixed(3)})`;

    this._age(this.lines, dt, 0.3); this._age(this.anns, dt, 0.4);
    const q = this.annQ[0];                                   // two announcements on screen at most, the rest wait their turn
    if (q && this.anns.length < 2 && (q.wait -= dt) <= 0) {
      this.annQ.shift();
      const el = document.createElement('div'); el.className = 'fb-an ' + q.cls; el.innerHTML = q.html;
      $('fb-ann').appendChild(el); this.anns.push({ el, t: q.dur, out: false });
      if (q.sound >= 0) this.g.audio.announce(q.sound);
    }
  }
  _age(list, dt, fade) {
    for (let i = list.length - 1; i >= 0; i--) {
      const it = list[i]; it.t -= dt;
      if (!it.out && it.t <= fade) { it.out = true; it.el.classList.add('out'); }
      if (it.t <= 0) { it.el.remove(); list.splice(i, 1); }
    }
  }
}
