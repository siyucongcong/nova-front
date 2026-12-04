// Persistent client settings.
const KEY = 'nf_settings';
const DEFAULTS = { name: '', quality: 'high', sens: 1, fov: 78, volume: 0.7, invertY: 0, fullscreen: 1, keys: {} };
// Rebindable keys: [id, label, default KeyboardEvent.code]. The game itself only ever asks for the default codes; the input
// layer translates whatever key the player bound to an action into that action's default code (see Input.rebind).
export const ACTIONS = [
  ['forward', '前进', 'KeyW'], ['back', '后退', 'KeyS'], ['left', '向左', 'KeyA'], ['right', '向右', 'KeyD'],
  ['jump', '跳跃 / 翻越', 'Space'], ['crouch', '蹲伏', 'KeyC'], ['sprint', '冲刺（坦克：瞄准镜）', 'ShiftLeft'],
  ['reload', '换弹', 'KeyR'], ['melee', '匕首近战', 'KeyV'], ['shield', '技能一（先锋：能量盾）', 'KeyQ'], ['dash', '技能二（先锋：突进打击）', 'KeyE'], ['leap', '技能三（先锋：超级跳跃）', 'KeyF'],
  ['vehicle', '上 / 下坦克', 'KeyG'], ['hero', '更换角色', 'KeyH'], ['talents', '天赋树', 'KeyT'], ['score', '战况', 'Tab'],
];
export const keyOf = (id) => (settings.keys && settings.keys[id]) || ACTIONS.find((a) => a[0] === id)[2];
/** The key currently bound to the action whose default key is `def` (what a hint on screen should show). */
export const boundTo = (def) => { const a = ACTIONS.find((k) => k[2] === def); return a ? keyOf(a[0]) : def; };
const NAMES = { Space: '空格', ShiftLeft: 'Shift', ShiftRight: '右 Shift', Tab: 'Tab', CapsLock: 'Caps', Enter: '回车', Backspace: '退格', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Insert: 'Ins', Delete: 'Del', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn' };
export const keyLabel = (code) => NAMES[code] || (code.startsWith('Key') ? code.slice(3) : code.startsWith('Digit') ? code.slice(5) : code.startsWith('Numpad') ? '小键盘 ' + code.slice(6) : code);
/** Keys that cannot be bound: the browser or the game needs them (Ctrl+W closes the tab, Esc pauses, F11 toggles fullscreen …). */
export const bindable = (code) => !/^(Escape|F\d+|Control|Alt|Meta|ContextMenu|PrintScreen|ScrollLock|Pause|NumLock)/.test(code);
export const settings = { ...DEFAULTS };
try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* ignore */ }
if (!settings.keys || typeof settings.keys !== 'object') settings.keys = {};
const q = new URLSearchParams(location.search).get('q');
if (q) settings.quality = q;
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* ignore */ } }

// ---- abnormal-exit detection: a heartbeat written while a match is on screen and removed on every clean exit.
// If a stale one is found at start-up the previous session died (tab / GPU crash), so step the quality down one tier.
const ALIVE = 'nf_alive', ORDER = ['low', 'medium', 'high', 'ultra'];
export let crashNotice = '';
try {
  const a = JSON.parse(localStorage.getItem(ALIVE) || 'null');
  if (a && Date.now() - a.t > 4000) {                     // a fresh stamp belongs to another tab that is still playing
    localStorage.removeItem(ALIVE);
    const i = ORDER.indexOf(a.q);
    if (!q && i > 0 && settings.quality === a.q) { settings.quality = ORDER[i - 1]; saveSettings(); crashNotice = '检测到上次游戏异常中断，画质已自动降低一档（可在「设置」中改回）。'; }
    else crashNotice = '检测到上次游戏异常中断。如果反复出现，请在「设置」中降低画质。';
  }
} catch { /* ignore */ }
export function heartbeat(on, quality) { try { if (on) localStorage.setItem(ALIVE, JSON.stringify({ t: Date.now(), q: quality })); else localStorage.removeItem(ALIVE); } catch { /* ignore */ } }
