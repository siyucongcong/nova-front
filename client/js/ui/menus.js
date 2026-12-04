// Lobby (battlefield picker, hero roster), pause menu and settings (incl. key bindings). Choosing a hero and the talent trees are in
// heroselect.js (this.hero). The lobby is up before any battlefield is loaded: nothing here may need game.world, game.gfx or game.hud.
import { MAPS } from '/shared/config.js';
import { promoOf } from './backdrop.js';
import { settings, saveSettings, ACTIONS, keyOf, keyLabel, bindable } from '../settings.js';
import { HeroMenus } from './heroselect.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Menus {
  constructor(game) {
    this.g = game; this.profile = null; this.busy = false;
    this._abil = () => { if (this.hero) this.hero.keysChanged(); };      // key hints in the lobby follow the bindings
    $('in-name').value = settings.name || '';
    $('in-room').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    const click = (id, fn) => $(id).addEventListener('click', () => { game.audio.init(); game.audio.ui(0); fn(); });
    // battlefield picker: picking one only changes the lobby's picture (game.selectMap); the battlefield itself is loaded on entering a battle
    { const el = $('map-pick');
      el.innerHTML = Object.entries(MAPS).map(([id, m]) => `<button class="map" data-map="${id}" style="--thumb:url('${promoOf(id).thumb}')"><b>${m.name}</b><small>${m.sub}</small></button>`).join('');
      el.querySelectorAll('.map').forEach((b) => b.addEventListener('click', () => { if (b.dataset.map === game.mapId) return; game.audio.init(); game.audio.ui(0); game.selectMap(b.dataset.map); }));
      this.setMap(game.mapId); }
    click('btn-quick', () => this.join(''));
    click('btn-join', () => { const c = $('in-room').value.trim(); if (!c) { this.msg('请输入房间号，或使用随机匹配'); return; } this.join(c); });
    click('btn-refresh', () => this.refreshRooms());
    $('in-room').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
    $('in-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-quick').click(); });
    click('btn-settings', () => this.openSettings()); click('btn-p-settings', () => this.openSettings());
    click('btn-set-close', () => { $('settings').classList.add('hidden'); saveSettings(); });
    click('btn-p-talents', () => this.openTalents()); click('btn-p-hero', () => this.openHeroPick());
    click('btn-tl-close', () => this.closeTalents());
    click('btn-respec', () => this.hero.respec());
    click('btn-resume', () => game.resume());
    click('btn-p-fs', () => game.input.fullscreen(!game.input.fs));
    click('btn-leave', () => game.leave());
    this._settingsUI(); this._keysUI();
    this.hero = new HeroMenus(game, this);      // the roster in the lobby, the in-battle hero change, the talent trees
    this.refreshRooms();
    this._roomTimer = setInterval(() => { if (!$('lobby').classList.contains('hidden')) this.refreshRooms(); }, 4000);
  }

  // ---- settings: tabs and the key bindings
  _keysUI() {
    const game = this.g, tabs = $('set-tabs');
    tabs.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { tabs.querySelectorAll('button').forEach((k) => k.classList.toggle('on', k === b)); $('tab-general').classList.toggle('hidden', b.dataset.tab !== 'general'); $('tab-keys').classList.toggle('hidden', b.dataset.tab !== 'keys'); this._capture(null); }));
    const list = $('key-list');
    const draw = () => {
      list.innerHTML = ACTIONS.map(([id, label, def]) => `<div class="keyrow"><span>${label}</span><button data-id="${id}" class="${keyOf(id) !== def ? 'mod' : ''}">${keyLabel(keyOf(id))}</button></div>`).join('');
      list.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => this._capture(b)));
    };
    const apply = () => { saveSettings(); game.input.rebind(); draw(); this._abil(); if (game.hud) game.hud.keyLabels(); };
    this._capture = (btn) => {
      if (this._cap) { this._cap.btn.classList.remove('wait'); this._cap.btn.textContent = keyLabel(keyOf(this._cap.btn.dataset.id)); window.removeEventListener('keydown', this._cap.fn, true); this._cap = null; }
      if (!btn) return;
      const fn = (e) => {
        e.preventDefault(); e.stopPropagation();
        if (e.code === 'Escape') { this._capture(null); return; }
        if (!bindable(e.code)) { $('key-hint').classList.add('warn'); setTimeout(() => $('key-hint').classList.remove('warn'), 900); return; }
        const id = btn.dataset.id, old = keyOf(id), other = ACTIONS.find(([k]) => k !== id && keyOf(k) === e.code);
        const set = (k, code) => { const def = ACTIONS.find((a) => a[0] === k)[2]; if (code === def) delete settings.keys[k]; else settings.keys[k] = code; };
        if (other) set(other[0], old);                 // taken: the two actions trade keys
        set(id, e.code);
        this._capture(null); apply();
      };
      btn.classList.add('wait'); btn.textContent = '按下按键…'; this._cap = { btn, fn }; window.addEventListener('keydown', fn, true);
    };
    $('btn-key-reset').addEventListener('click', () => { this._capture(null); settings.keys = {}; apply(); });
    $('btn-set-close').addEventListener('click', () => this._capture(null));
    draw();
  }

  msg(t) { $('lobby-msg').textContent = t || ''; }
  /** the battlefield picker shows which one is chosen */
  setMap(id) { $('map-pick').querySelectorAll('.map').forEach((b) => b.classList.toggle('on', b.dataset.map === id)); }
  showLobby(v) { $('lobby').classList.toggle('hidden', !v); if (this.g.backdrop) this.g.backdrop.setActive(v); if (v) { this.refreshRooms(); this.hero.refresh(); } }
  showPause(v) { $('pause').classList.toggle('hidden', !v); }
  get talentsOpen() { return !$('talents').classList.contains('hidden'); }
  get anyOverlay() { return this.talentsOpen || this.heroPickOpen || !$('settings').classList.contains('hidden') || !$('pause').classList.contains('hidden'); }

  async refreshRooms() {
    const st = $('srv-status');
    try {
      const r = await (await fetch('/api/rooms', { cache: 'no-store' })).json();
      st.textContent = '服务器在线'; st.className = 'pill ok';
      const list = $('room-list');
      if (!r.rooms.length) { list.innerHTML = '<p class="empty">暂无战场 — 点击随机匹配开启第一个</p>'; return; }
      list.innerHTML = r.rooms.sort((a, b) => b.players - a.players).map((x) => `<div class="room" data-code="${esc(x.code)}"><b>${esc(x.code)}<em>${MAPS[x.map] ? MAPS[x.map].name : ''}</em></b><div class="cap"><i style="width:${(x.players / r.max) * 100}%"></i></div><span>${x.players}/${r.max}</span></div>`).join('');
      list.querySelectorAll('.room').forEach((el) => el.addEventListener('click', () => { $('in-room').value = el.dataset.code; this.join(el.dataset.code); }));
    } catch { st.textContent = '服务器离线'; st.className = 'pill bad'; }
  }

  async join(code) {
    if (this.busy) return;
    this.busy = true; this.msg('正在接入战场…');
    settings.name = $('in-name').value.trim().slice(0, 14); saveSettings();
    try { await this.g.join(code, settings.name); this.msg(''); }
    catch (e) { this.msg(e.message || '加入失败'); }
    this.busy = false;
  }

  // ---- heroes and talents: ui/heroselect.js
  setProfile(p) { this.profile = p; this.hero.setProfile(p); }
  openTalents(hero) { this.hero.openTalents(hero); }
  closeTalents() { this.hero.closeTalents(); }
  get heroPickOpen() { return this.hero.pickOpen; }
  openHeroPick() { this.hero.openPick(); }
  closeHeroPick() { this.hero.closePick(); }

  // ---- settings
  openSettings() { $('settings').classList.remove('hidden'); this.g.onOverlay(); }
  _settingsUI() {
    const seg = (id, key, cast) => {
      const el = $(id), sync = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(settings[key]) === b.dataset.v));
      el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { settings[key] = cast(b.dataset.v); sync(); saveSettings(); this.g.applySettings(); }));
      sync();
    };
    const range = (id, out, key, fmt) => {
      const el = $(id), o = $(out), sync = () => { o.textContent = fmt(settings[key]); };
      el.value = settings[key]; sync();
      el.addEventListener('input', () => { settings[key] = Number(el.value); sync(); this.g.applySettings(); });
      el.addEventListener('change', saveSettings);
    };
    seg('set-quality', 'quality', String); seg('set-invert', 'invertY', Number); seg('set-fs', 'fullscreen', Number);
    range('set-sens', 'out-sens', 'sens', (v) => v.toFixed(2)); range('set-fov', 'out-fov', 'fov', (v) => v + '°'); range('set-vol', 'out-vol', 'volume', (v) => Math.round(v * 100) + '%');
  }
}
