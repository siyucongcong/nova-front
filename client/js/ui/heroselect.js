// Choosing a hero and spending talent points — in the lobby (before joining a battle) and from inside a battle.
//
//   lobby      the roster (#lb-roster) and the selected hero's card (#lb-hero); the choice is kept in settings.hero and is
//              what the join message asks for
//   #heropick  the same roster during a battle (H, or the pause menu): asks the server for another hero — at once inside the
//              own camp, at the next respawn anywhere else
//   #talents   one tree per hero, switchable with the tabs, usable in the lobby and in a battle alike: points are spent over
//              HTTP (POST /api/talent, the token in the body), and the server passes the new numbers on to a battle in progress
//
// Everything shown comes from the hero data (shared/config.js + shared/heroes.js); nothing here knows a particular hero.
import { HEROES, TALENTS, BRANCH_NAMES, WEAPONS, xpForLevel, talentBlocked, MAX_LEVEL, computeStats } from '/shared/config.js';
import { HERO_ORDER, STAT_ROWS } from '/shared/heroes.js';
import { abilityIcon } from './abilities.js';
import { settings, saveSettings, keyLabel, boundTo } from '../settings.js';
import { initLobbyFit } from './lobbyfit.js';

const $ = (id) => document.getElementById(id);
const BLANK = (id) => ({ hero: id, xp: 0, level: 1, next: xpForLevel(1), talents: {}, points: 0, kills: 0 });
const BARS = [['hp', '生存'], ['move', '机动'], ['range', '射程'], ['hard', '上手难度']];
// [default key code(s) or a fixed label, what it does]: the caps print whatever the player bound (settings → 按键)
const COMMON_KEYS = [[['KeyW', 'KeyA', 'KeyS', 'KeyD'], '移动'], [['ShiftLeft'], '冲刺'], [['Space'], '跳跃 / 翻越'], [['KeyC'], '蹲伏'], ['LMB', '射击'], ['RMB', '瞄准'], [['KeyR'], '换弹'], [['KeyV'], '匕首近战'], [['KeyG'], '上/下坦克'], [['KeyH'], '更换角色'], [['KeyT'], '天赋'], [['Tab'], '战况'], ['F11', '全屏']];
const cap = (k) => (Array.isArray(k) ? k.map((c) => keyLabel(boundTo(c))).join('') : k).toUpperCase();
const abilKey = (k) => (/^[A-Z]$/.test(k) ? keyLabel(boundTo('Key' + k)) : k);

// a stat as the talent screen prints it (kinds: see STAT_ROWS in shared/heroes.js)
const num = (v) => String(Math.round(v * 100) / 100);
function fmt(v, unit = '', kind) {
  if (kind === 'pct') return (v >= 1 ? '+' : '') + Math.round((v - 1) * 100) + '%';
  if (kind === 'pct0') return v ? '+' + Math.round(v * 100) + '%' : '—';
  if (kind === 'pc') return Math.round(v * 100) + '%';
  if (kind === 'x') return '×' + num(v);
  return v ? num(v) + (unit ? ' ' + unit : '') : unit ? '0 ' + unit : '—';
}

export class HeroMenus {
  constructor(game, menus) {
    this.g = game; this.m = menus; this.profiles = {};
    this.sel = HEROES[settings.hero] ? settings.hero : 'vanguard';      // the lobby's choice
    this.pick = this.sel; this.tab = this.sel; this.busy = false;
    const roster = (id, fn) => $(id).addEventListener('click', (e) => { const b = e.target.closest('[data-hero]'); if (b) { game.audio.init(); game.audio.ui(0); fn(b.dataset.hero); } });
    roster('lb-roster', (id) => this.select(id));
    roster('hp-roster', (id) => { this.pick = id; this.renderPick(); });
    roster('tl-tabs', (id) => { this.tab = id; this.renderTalents(); });
    $('lb-hero').addEventListener('click', (e) => { if (e.target.closest('[data-act="talents"]')) { game.audio.ui(0); this.openTalents(this.sel); } });
    $('hp-hero').addEventListener('click', (e) => { if (e.target.closest('[data-act="talents"]')) { game.audio.ui(0); this.openTalents(this.pick); } });
    $('btn-hp-close').addEventListener('click', () => this.closePick());
    $('btn-hp-go').addEventListener('click', () => { game.audio.ui(1); game.askHero(this.pick); settings.hero = this.sel = this.pick; saveSettings(); this.renderLobby(); this.closePick(); });
    this.keysChanged(true);
    game.lobbyHero = this.sel;
    this.renderLobby(); this.refresh();
    // the lobby is laid out for the hero with the longest card, so picking another one never moves the layout (ui/lobbyfit.js)
    initLobbyFit((probe) => { for (const id of HERO_ORDER) { $('lb-hero').innerHTML = this.lobbyCard(id); if (probe() === false) break; } $('lb-hero').innerHTML = this.lobbyCard(this.sel); });
  }

  /** the key bindings changed (or first draw): print the key hints again */
  keysChanged(first) { $('lb-keys').innerHTML = COMMON_KEYS.map(([k, t]) => `<span><kbd>${cap(k)}</kbd>${t}</span>`).join(''); if (!first) { this.renderLobby(); if (this.g.menus && this.g.menus.heroPickOpen) this.renderPick(); } }
  of(id) { return this.profiles[id] || BLANK(id); }
  async _post(url, body) { const r = await fetch(url, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: this.g.net.token || '', ...body }) }); return r.json(); }
  /** every hero's level, experience and talents as the server has them */
  async refresh() {
    try { const r = await this._post('/api/profile', {}); if (r && r.heroes) { this.profiles = r.heroes; this.known = !!r.token; this._redraw(); } } catch { /* offline: the lobby says so already */ }
  }
  /** the hero being played, as the battle reports it (experience gained, a level, talents changed) */
  setProfile(p) { if (p && HEROES[p.hero]) { this.profiles[p.hero] = p; this.known = true; this._redraw(); } }
  _redraw() { if (!$('lobby').classList.contains('hidden')) this.renderLobby(); if (this.talentsOpen) this.renderTalents(); if (this.pickOpen) this.renderPick(); }

  // ------------------------------------------------------------------ the roster and a hero's card
  rosterHtml(sel, playing) {
    return HERO_ORDER.map((id) => {
      const h = HEROES[id], p = this.of(id);
      return `<button class="hx-chip${id === sel ? ' on' : ''}${id === playing ? ' cur' : ''}" data-hero="${id}">${abilityIcon(h.emblem, 'hx-em')}<b>${h.name}</b><small>${h.role}</small><em>LV ${p.level}</em>${p.points > 0 ? `<i class="hx-pts">${p.points}</i>` : ''}${id === playing ? '<i class="hx-cur">使用中</i>' : ''}</button>`;
    }).join('');
  }
  cardHtml(id, o = {}) {
    const h = HEROES[id], p = this.of(id), w = WEAPONS[h.weapon] || {}, ps = h.passive;
    const bars = BARS.map(([k, t]) => `<span><small>${t}</small><i>${[1, 2, 3, 4, 5].map((n) => `<u class="${n <= ((h.bars || {})[k] | 0) ? 'on' : ''}"></u>`).join('')}</i></span>`).join('');
    const row = (key, icon, name, desc, cls = '') => `<li class="${cls}"><span class="hx-ico">${abilityIcon(icon)}</span><kbd>${key}</kbd><b>${name}</b><span>${desc}</span></li>`;
    return `<div class="hero-top"><div class="emblem">${abilityIcon(h.emblem, 'hx-emblem')}</div>
        <div><h2>${h.name} <em>${h.code}</em><span class="hx-role">${h.role}</span></h2><p>${h.desc}</p></div><div class="lvl"><b>${p.level}</b><small>LEVEL</small></div></div>
      <div class="xpline"><i style="width:${p.level >= MAX_LEVEL ? 100 : (p.xp / xpForLevel(p.level)) * 100}%"></i></div>
      <div class="xpnum"><span>${p.xp} / ${xpForLevel(p.level)} XP${p.kills ? ` · 累计击杀 ${p.kills}` : ''}</span><span class="hx-points">${p.points > 0 ? `${p.points} 技能点可用` : ''}</span></div>
      <div class="hx-bars">${bars}</div>
      <ul class="abil hx-abil">${row('LMB', 'scope', '主武器', `<i class="hx-wn">${w.name || ''}</i>${h.weaponDesc || ''}`, 'wpn')}${ps ? row('被动', ps.icon || ps.id, ps.name, ps.desc, 'psv') : ''}${h.abilities.map((a) => row(abilKey(a.key), a.icon || a.id, a.name, a.desc)).join('')}</ul>
      <div class="hero-actions"><button class="btn" data-act="talents">天赋树${p.points > 0 ? ` · ${p.points} 点可用` : ''}</button><span class="soon">${o.note || ''}</span></div>`;
  }

  // ------------------------------------------------------------------ lobby
  select(id) {
    if (!HEROES[id]) return;
    this.sel = id; settings.hero = id; saveSettings(); this.g.lobbyHero = id;
    this.renderLobby();
  }
  renderLobby() {
    $('lb-roster').innerHTML = this.rosterHtml(this.sel);
    $('lb-hero').innerHTML = this.lobbyCard(this.sel);
  }
  lobbyCard(id) { return this.cardHtml(id, { note: '每个角色单独升级，各有一棵天赋树；战场外也可以加点' }); }

  // ------------------------------------------------------------------ changing hero during a battle
  get pickOpen() { return !$('heropick').classList.contains('hidden'); }
  openPick() {
    const g = this.g;
    if (g.mode !== 'play') return;
    this.pick = g.pendingHero || g.heroId;
    $('heropick').classList.remove('hidden'); this.renderPick(); g.onOverlay(); this.refresh();
  }
  closePick() { if (!this.pickOpen) return; $('heropick').classList.add('hidden'); this.g.onOverlayClosed(); }
  renderPick() {
    const g = this.g, cur = g.heroId, same = this.pick === cur && !g.pendingHero, btn = $('btn-hp-go');
    $('hp-roster').innerHTML = this.rosterHtml(this.pick, cur);
    $('hp-hero').innerHTML = this.cardHtml(this.pick);
    btn.disabled = same; btn.textContent = same ? '当前角色' : this.pick === cur ? `继续使用 ${HEROES[cur].name}` : `更换为 ${HEROES[this.pick].name}`;
    $('hp-tip').textContent = g.pendingHero && g.pendingHero !== cur ? `已预约：下次部署时换成 ${HEROES[g.pendingHero].name}` : '站在己方军营里、5 秒内没有受伤：立刻更换并重新部署。其他情况：下次重新部署时生效。';
  }

  // ------------------------------------------------------------------ talents
  get talentsOpen() { return !$('talents').classList.contains('hidden'); }
  openTalents(hero) {
    const g = this.g;
    this.tab = HEROES[hero] ? hero : g.mode === 'play' ? g.heroId : this.sel;
    $('talents').classList.remove('hidden'); this.renderTalents(); g.onOverlay(); this.refresh();
  }
  closeTalents() { if (!this.talentsOpen) return; $('talents').classList.add('hidden'); this.g.onOverlayClosed(); }
  tip(t) { $('tl-tip').textContent = t; }

  renderTalents(preview = null) {
    const id = this.tab, h = HEROES[id], p = this.of(id), body = $('tl-body'), g = this.g;
    $('tl-kicker').textContent = `${h.name} ${h.code} // 天赋矩阵 · LV ${p.level}`;
    $('tl-points').textContent = p.points;
    $('tl-tabs').innerHTML = this.rosterHtml(id, g.mode === 'play' ? g.heroId : null);
    body.innerHTML = '';
    BRANCH_NAMES[id].forEach((bn, b) => {
      const col = document.createElement('div'); col.className = 'tl-branch'; col.innerHTML = `<h3>${bn}</h3>`;
      for (const node of TALENTS[id].filter((n) => n.branch === b).sort((x, y) => x.row - y.row)) {
        const rank = p.talents[node.id] | 0, blocked = talentBlocked(id, p.talents, p.points, node.id);
        const el = document.createElement('div');
        el.className = 'tl-node' + (rank >= node.max ? ' max' : rank > 0 ? ' has' : '') + (!blocked ? ' can' : rank === 0 && node.req && !(p.talents[node.req] | 0) ? ' locked' : '');
        el.innerHTML = `<b>${node.name}</b><p>${node.desc}${node.max > 1 ? '（每级）' : ''}</p><div class="rank">${Array.from({ length: node.max }, (_, i) => `<i class="${i < rank ? 'on' : ''}"></i>`).join('')}</div>`;
        el.addEventListener('mouseenter', () => {
          this.tip(blocked && rank < node.max ? `${node.name}：${blocked}` : rank >= node.max ? `${node.name}：已满级` : `${node.name}：点击学习（${rank}/${node.max}），右侧数值显示学习后的变化`);
          this._stats(rank < node.max ? { ...p.talents, [node.id]: rank + 1 } : null);
        });
        el.addEventListener('mouseleave', () => this._stats(null));
        el.addEventListener('click', () => this.learn(node, blocked));
        if (col.querySelector('.tl-node')) col.appendChild(Object.assign(document.createElement('i'), { className: 'tl-link' }));
        col.appendChild(el);
      }
      body.appendChild(col);
    });
    this._stats(preview);
  }
  // the numbers the points have bought so far; `next`: the talents as they would be after the hovered node
  _stats(next) {
    const id = this.tab, p = this.of(id), base = computeStats(id, {}), now = computeStats(id, p.talents), then = next ? computeStats(id, next) : null;
    $('tl-stats').innerHTML = `<h3>当前数值</h3>` + (STAT_ROWS[id] || []).map(([k, label, unit, kind]) => {
      const a = now[k], b = then ? then[k] : a, up = a !== base[k];
      return `<div class="${b !== a ? 'chg' : up ? 'up' : ''}"><span>${label}</span><b>${fmt(a, unit, kind)}</b>${b !== a ? `<em>→ ${fmt(b, unit, kind)}</em>` : ''}</div>`;
    }).join('');
  }
  async _change(url, body, sound) {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await this._post(url, body);
      if (r && r.heroes) { this.profiles = r.heroes; this.known = !!r.token; }
      if (!r || !r.token) this.tip('还没有战斗记录：先进入一次战场，升级后才有技能点');
      else if (!r.ok) this.tip('没有成功：技能点不足或前置天赋未学习');
      else this.g.audio.ui(sound);
    } catch { this.tip('无法连接服务器'); }
    this.busy = false; this._redraw();
  }
  learn(node, blocked) {
    if (blocked) { this.g.audio.ui(2); this.tip(`${node.name}：${blocked}`); return; }
    this._change('/api/talent', { hero: this.tab, node: node.id }, 1);
  }
  respec() { this._change('/api/respec', { hero: this.tab }, 0); }
}
