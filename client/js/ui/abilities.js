// Ability bar: the hero's abilities, docked to the left of the ammo readout in the bottom-right corner (css/abilities.css).
//
// Nothing in here knows a particular hero. The slots are built from HEROES[id].abilities — { key, id, name } plus the optional
// `icon` (a name in ICONS; default: the ability id) and `big` (a larger, emphasised slot) — and every frame each slot is
// painted from a plain state object, so a hero only has to say what its abilities are doing:
//
//   cd, cdMax        seconds left / full length of the cooldown             → clockwise wipe + seconds (wipe only when cdMax is under 1.5 s)
//   charges, max     stored uses                                            → pips over the tile; the next one fills with cd / cdMax
//   active           in use right now (held, dashing, cloaked, transformed) → lit tile
//   time, timeMax    seconds left of the active or armed window             → draining bar along the bottom of the tile
//   meter            0..1 resource it runs on (shield energy, rage)         → fill rising behind the icon
//   need             0..1 share of the meter one use takes                  → tick on the fill, "62%" until there is enough
//   blocked          cannot be used at the moment (overloaded, silenced)    → red, struck through
//   recast           waits for a second press                               → amber pulse
//   hidden           the slot is not shown for now
//   icon, key        stand in for the static ones for now (F turning into "change back")
//
// Every field is optional; a slot with none of them is simply ready. Usage: bar.setHero('vanguard'), then each frame
// bar.update(dt, { shield: { active, meter }, dash: { cd, cdMax }, … }) keyed by ability id.
import { HEROES } from '/shared/config.js';
import { keyLabel, boundTo } from '../settings.js';
import { GPT_ICONS, gptIconBody } from './icons-gpt.js';

// 48 x 48, drawn with the stroke the rest of the HUD uses. Keyed by ability id.
export const ICONS = {
  // 先锋
  shield: '<path d="M24 5l15 6v12c0 9-6 16-15 20C15 39 9 32 9 23V11z"/><path d="M24 13v22M16 20l8 4 8-4" stroke-width="1.6"/>',
  dash: '<path d="M6 24h22M20 12l14 12-14 12M34 14l8 10-8 10"/>',
  jump: '<path d="M24 40V12M12 22l12-12 12 12M10 40h28"/>',
  // 猎隼
  beacon: '<path d="M5 24c5-8 11-12 19-12s14 4 19 12c-5 8-11 12-19 12S10 32 5 24z"/><circle cx="24" cy="24" r="5.5"/><path d="M24 3v5M24 40v5" stroke-width="1.6"/>',
  grapple: '<g transform="translate(27 21) rotate(45)"><path d="M0 27V-15"/><path d="M-12-9C-12 3-6 7 0 7s12-4 12-16"/><path d="M-12-4v-6h6M12-4v-6H6" stroke-width="1.6"/></g>',
  pierce: '<path d="M21 5v12M21 31v12M28 5v12M28 31v12" stroke-width="1.6"/><path d="M4 24h34M32 17l8 7-8 7"/>',
  // 狂兽
  roar: '<path d="M7 19h7l9-7v24l-9-7H7z"/><path d="M30 17c3 4 3 10 0 14M36 11c6 8 6 18 0 26"/>',
  pounce: '<path d="M5 38C7 18 23 9 36 21"/><path d="M39 9v14H25"/><path d="M26 42h18M30 36l-3 5M35 34v6M40 36l3 5" stroke-width="1.6"/>',
  beast: '<g fill="currentColor" stroke="none"><path d="M17 4c5 12 2 26-10 40 5-13 7-26 10-40z"/><path d="M29 3c5 13 2 28-10 43 5-14 7-28 10-43z"/><path d="M41 4c5 12 2 26-10 40 5-13 7-26 10-40z"/></g>',
  slam: '<path d="M24 4v19M15 15l9 9 9-9"/><path d="M4 33h9l4 7 5-11 5 11 4-9 4 5h9"/>',
  // 火神
  rocket: '<path d="M41 7c-9 0-16 4-21 11l-4 6 8 8 6-4c7-5 11-12 11-21z"/><circle cx="31" cy="17" r="3" stroke-width="1.6"/><path d="M16 24l-8 1-3 5 8 1M24 32l-1 8-5 3-1-8M13 35l-6 6"/>',
  barrier: '<path d="M9 8h30v27H9z"/><path d="M9 21h30M19 8v13M29 21v14" stroke-width="1.6"/><path d="M4 42h40"/>',
  barrage: '<path d="M12 41V19M6 25l6-7 6 7M24 41V8M18 15l6-7 6 7M36 41V19M30 25l6-7 6 7"/>',
  // 铸匠
  turret: '<path d="M11 13h19v11H11z"/><path d="M30 16h13M30 21h13" stroke-width="1.6"/><path d="M20 24v8M20 32L8 43M20 32l12 11"/>',
  emp: '<path d="M27 5L13 27h9l-3 16 15-23h-9z"/><path d="M7 12c-5 7-5 17 0 24M41 12c5 7 5 17 0 24" stroke-width="1.6"/>',
  drone: '<circle cx="11" cy="12" r="6"/><circle cx="37" cy="12" r="6"/><circle cx="11" cy="36" r="6"/><circle cx="37" cy="36" r="6"/><path d="M15 16l5 5M33 16l-5 5M15 32l5-5M33 32l-5-5" stroke-width="1.6"/><path d="M19 19h10v10H19z"/>',
  // 幽影
  cloak: '<g stroke-linecap="butt" stroke-dasharray="4 4"><circle cx="24" cy="14" r="7.5"/><path d="M8 43c0-12 6-19 16-19s16 7 16 19"/></g>',
  blink: '<path d="M7 13l9 11-9 11" opacity=".4"/><path d="M19 13l9 11-9 11" opacity=".7"/><path d="M31 13l9 11-9 11"/>',
  mark: '<path d="M42 6L28 30 18 20z"/><path d="M13 21l14 14M19 29L8 40"/>',
  // 通用
  melee: '<g stroke-linecap="butt" stroke-linejoin="round"><path d="M14 22v-8a3 3 0 0 1 6 0v-2a3 3 0 0 1 6 0v2a3 3 0 0 1 6 0v3a3 3 0 0 1 6 0v12c0 7-5 11-12 11s-12-4-14-9l-3-7c-1-3 3-5 5-2l4 6"/><path d="M20 14v8M26 14v8M32 17v6" stroke-width="1.6"/></g>',
  knife: '<path d="M9 39l5-5M14 34l-3-3 4-4 6 6-4 4zM19 29L37 9l3 0 0 4L23 33" stroke-linejoin="round"/><path d="M22 27L38 11" stroke-width="1.4"/>',
  unknown: '<path d="M24 7l17 17-17 17L7 24z"/>',
};
// The artwork in icons-gpt.js (generated, then traced to paths) replaces the hand-drawn glyph of the same name; the ones above
// stay as the fallback for a name that has no generated icon.
for (const k in GPT_ICONS) ICONS[k] = gptIconBody(k);
/** The icon of an ability as an <svg> string — also for menus (hero cards, talent tree headers). */
export const abilityIcon = (name, cls = 'ab-ico') => `<svg class="${cls}" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square">${ICONS[name] || ICONS.unknown}</svg>`;

const READY = Object.freeze({});
const QUICK = 1.5;      // cooldowns shorter than this (seconds) get no countdown number, no "ready" ping and no "not yet" shake
const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
// the key printed under a slot → the code the Input class reports, for the press / "not yet" feedback
const capOf = (key) => (/^[A-Z]$/.test(key) ? keyLabel(boundTo('Key' + key)) : key);      // what the key cap shows: the key the player bound (settings → 按键)
const codeOf = (key) => (/^[A-Z]$/.test(key) ? 'Key' + key : /^[0-9]$/.test(key) ? 'Digit' + key : null);

export class AbilityBar {
  /** root: the #abilities element. input (optional): the game's Input, for key feedback. dock (optional): the element the bar sits to the left of. */
  constructor(root, { input = null, dock = null } = {}) {
    this.root = root; this.input = input; this.hero = null; this.slots = [];
    // the stylesheet travels with this module: load it if the page has not
    if (!document.querySelector('link[href*="abilities.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/css/abilities.css'; document.head.appendChild(l); }
    // keep the bar clear of the ammo block whatever its width (digits, number of magazine pips)
    if (dock && window.ResizeObserver) new ResizeObserver(() => { const w = dock.offsetWidth; if (w) root.style.setProperty('--dock', w + 'px'); }).observe(dock);
  }

  /** Rebuild the slots for a hero (or for an explicit ability list). */
  setHero(id, list = (HEROES[id] || {}).abilities || []) {
    this.hero = id; this.root.textContent = '';
    this.slots = list.map((a) => {
      const el = document.createElement('div');
      el.className = 'ab-slot' + (a.big ? ' big' : ''); el.dataset.ab = a.id; el.setAttribute('aria-label', a.name || a.id);
      el.innerHTML = `<div class="ab-pips"></div><div class="ab-tile"><div class="ab-face"><i class="ab-meter"></i><i class="ab-need"></i>${abilityIcon(a.icon || a.id)}<i class="ab-cd"></i><i class="ab-strike"></i><i class="ab-time"><u></u></i><i class="ab-flash"></i></div><b class="ab-num"></b><i class="ab-ring"></i></div><kbd class="ab-key"></kbd>`;
      this.root.appendChild(el);
      const q = (c) => el.querySelector(c);
      const s = { a, el, pips: q('.ab-pips'), tile: q('.ab-tile'), meter: q('.ab-meter'), need: q('.ab-need'), time: q('.ab-time u'), flash: q('.ab-flash'), num: q('.ab-num'), ring: q('.ab-ring'), key: q('.ab-key'), state: '', denyT: 0, v: { icon: a.icon || a.id } };
      this._set(s, 'key', a.key, (v) => { s.key.textContent = capOf(v); });
      return s;
    });
  }

  /** states: { [ability id]: state } — see the top of this file. Abilities without an entry are shown ready. */
  update(dt, states) {
    for (const s of this.slots) this._paint(s, (states && states[s.a.id]) || READY, dt);
  }

  // write to the DOM only when the value shown actually changes
  /** the key bindings changed: print the key caps again */
  keysChanged() { for (const s of this.slots) { s.v.key = null; s.key.textContent = capOf(s.a.key); } }
  _set(s, k, v, apply) { if (s.v[k] !== v) { s.v[k] = v; apply(v); } }

  _paint(s, st, dt) {
    const { el } = s, was = s.state, a = s.a;
    this._set(s, 'icon', st.icon || a.icon || a.id, (v) => { el.querySelector('.ab-ico').outerHTML = abilityIcon(v); });
    this._set(s, 'key', st.key || a.key, (v) => { s.key.textContent = capOf(v); });

    const max = st.max | 0, charges = max ? Math.min(Math.max(st.charges | 0, 0), max) : 0;
    const cd = st.cd > 0 ? st.cd : 0, left = cd > 0 ? clamp01(cd / (st.cdMax || cd)) : 0;
    const empty = max ? charges === 0 : cd > 0.05;                               // nothing to spend right now
    const quick = st.cdMax > 0 && st.cdMax < QUICK;                              // back in a blink (melee swing): the wipe says it all
    const metered = st.meter != null, short = st.need != null && (st.meter || 0) < st.need;
    const state = st.blocked ? 'blocked' : st.recast ? 'recast' : st.active ? 'active' : empty ? 'wait' : short ? 'short' : 'ready';

    // the key was pressed: a nudge when it takes, a shake and a red rim when the ability could not be used
    if (s.denyT > 0) s.denyT -= dt;
    const code = this.input && codeOf(st.key || a.key);
    if (code && this.input.pressed(code) && !st.hidden && s.tile.animate) {
      if ((was === 'wait' || was === 'short' || was === 'blocked') && !quick) { s.denyT = 0.22; s.tile.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }], { duration: 220 }); }
      else s.tile.animate([{ transform: 'scale(.9)' }, { transform: 'scale(1)' }], { duration: 170, easing: 'ease-out' });
    }

    // number in the middle: seconds of cooldown, or how far the resource is towards one use
    let num = '', pct = false;
    if (!st.active && !st.recast) {
      if (empty && cd > 0.05) num = quick ? '' : String(Math.ceil(cd));
      else if (short) { num = Math.floor(clamp01((st.meter || 0) / st.need) * 100) + '%'; pct = true; }
    }
    const timed = st.time != null && (st.active || st.recast);
    const cls = `ab-slot${a.big ? ' big' : ''} ${state}${num ? ' numbered' : ''}${timed ? ' timed' : ''}${metered ? (st.meter >= 0.995 ? ' metered full' : ' metered') : ''}${st.need != null ? ' needs' : ''}${st.blocked && !num ? ' strike' : ''}${st.hidden ? ' off' : ''}${s.denyT > 0 ? ' deny' : ''}`;
    this._set(s, 'cls', cls, (v) => { el.className = v; });
    this._set(s, 'num', num, (v) => { s.num.textContent = v; s.num.classList.toggle('pct', pct); });
    // cooldown wipe + rim (only while there is nothing to spend; a recharging charge shows in its pip instead)
    this._set(s, 'p', empty && state !== 'active' && state !== 'recast' ? Math.round(left * 200) / 2 : 0, (v) => el.style.setProperty('--p', v + '%'));
    if (metered) this._set(s, 'm', Math.round(clamp01(st.meter) * 100), (v) => { s.meter.style.height = v + '%'; });
    if (st.need != null) this._set(s, 'n', Math.round(clamp01(st.need) * 100), (v) => { s.need.style.bottom = v + '%'; });
    if (timed) this._set(s, 't', Math.round(clamp01(st.time / (st.timeMax || st.time || 1)) * 100) / 100, (v) => { s.time.style.transform = `scaleX(${v})`; });

    // charges: one pip each, the one being recharged fills from the left
    this._set(s, 'max', max, (v) => { let h = ''; for (let i = 0; i < v; i++) h += '<i><u></u></i>'; s.pips.innerHTML = h; s.v.ch = -1; s.v.cf = -1; });
    let gained = false;
    if (max) {
      gained = s.v.ch >= 0 && charges > s.v.ch;
      this._set(s, 'ch', charges, (v) => { for (let i = 0; i < max; i++) s.pips.children[i].classList.toggle('on', i < v); });
      const fill = charges < max && cd > 0 ? Math.round((1 - left) * 50) / 50 : 0;
      this._set(s, 'cf', charges < max ? charges + fill : -1, () => { for (let i = 0; i < max; i++) s.pips.children[i].firstChild.style.transform = i === charges ? `scaleX(${fill})` : ''; });
    }

    // a ping when it comes off cooldown, a charge comes back, or the resource reaches what one use takes
    if (was && !quick && !st.hidden && (gained || (state === 'ready' && (was === 'wait' || was === 'short' || was === 'blocked')))) this._pop(s);
    s.state = state;
  }

  _pop(s) {
    if (!s.tile.animate) return;
    s.tile.animate([{ transform: 'scale(1.16)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.2, 1.5, .4, 1)' });
    s.flash.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
    s.ring.animate([{ opacity: 0.9, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.55)' }], { duration: 520, easing: 'cubic-bezier(.1, .7, .3, 1)' });
  }
}
