// Keyboard / mouse state with edge detection, pointer lock, fullscreen and browser-shortcut protection.
//
// Browsers keep a few shortcuts for themselves (Ctrl+W / Ctrl+T / Ctrl+N …) and a page cannot cancel them in a normal window,
// so "crouch (Ctrl) + forward (W)" closes the tab. In fullscreen Chromium hands every shortcut to the page first, which is why
// Ctrl only counts as a game key while `ctrlSafe` is true.
import { ACTIONS, keyOf } from './settings.js';

export class Input {
  constructor(canvas) {
    this.canvas = canvas; this.keys = new Set(); this.pressedSet = new Set(); this.buttons = [false, false, false]; this.btnPressed = [false, false, false];
    this.dx = 0; this.dy = 0; this.wheel = 0; this.locked = false; this.enabled = false; this.onLockChange = null;
    this.guard = false;            // true while in a match: swallow browser shortcuts wherever the browser allows it
    this.fs = !!document.fullscreenElement; this.onFullscreen = null; this.onCtrlBlocked = null;
    this.kbLock = !!(navigator.keyboard && navigator.keyboard.lock);
    this.fsSupported = !!document.documentElement.requestFullscreen;
    this.rebind();
    const game = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyC', 'KeyQ', 'KeyE', 'KeyF', 'KeyG', 'KeyR', 'KeyT', 'KeyV', 'Tab', 'ControlLeft'];
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'F11' && !this.fs && this.fsSupported) { e.preventDefault(); if (!e.repeat) this.fullscreen(true); return; }   // upgrade F11 to page fullscreen (shortcut protection + Esc handling)
      if (this.guard) {
        if (e.code === 'Escape' && this.locked) this.unlock();     // only delivered while Esc is keyboard-locked (fullscreen): pause without leaving fullscreen
        if (e.ctrlKey || e.altKey || e.metaKey) e.preventDefault();   // Ctrl+W/T/N/S/D/R, Alt+← … (honoured for the reserved ones only in fullscreen)
        if (e.code === 'ControlLeft' && !e.repeat && this.locked && !this.ctrlSafe && this.onCtrlBlocked) this.onCtrlBlocked();
      }
      if (this.locked && (game.includes(e.code) || this.map.has(e.code) || e.code.startsWith('Key') || e.code.startsWith('Digit') || e.code.startsWith('Arrow'))) e.preventDefault();
      if (e.code === 'Tab') e.preventDefault();
      const code = this.logical(e.code);
      if (!code) return;
      if (!e.repeat) this.pressedSet.add(code);
      this.keys.add(code);
    });
    window.addEventListener('keyup', (e) => { const code = this.logical(e.code); if (code) this.keys.delete(code); });
    window.addEventListener('blur', () => { this.keys.clear(); this.buttons.fill(false); });
    canvas.addEventListener('mousedown', (e) => { if (!this.locked) return; if (e.button < 3) { this.buttons[e.button] = true; this.btnPressed[e.button] = true; } e.preventDefault(); });
    window.addEventListener('mouseup', (e) => { if (e.button < 3) this.buttons[e.button] = false; });
    // mouse side buttons would navigate "back" and throw the match away
    const noNav = (e) => { if (this.guard && e.button > 2) e.preventDefault(); };
    window.addEventListener('mousedown', noNav); window.addEventListener('mouseup', noNav); window.addEventListener('auxclick', noNav);
    window.addEventListener('mousemove', (e) => { if (this.locked) { this.dx += e.movementX || 0; this.dy += e.movementY || 0; } });
    // non-passive so Ctrl+wheel cannot zoom the page mid-fight
    window.addEventListener('wheel', (e) => { if (this.locked) { this.wheel += Math.sign(e.deltaY); e.preventDefault(); } else if (this.guard && e.ctrlKey) e.preventDefault(); }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) { this.keys.clear(); this.buttons.fill(false); }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    document.addEventListener('fullscreenchange', () => {
      this.fs = !!document.fullscreenElement; this._syncKb();
      if (!this.fs) this.keys.delete('ControlLeft');
      if (this.onFullscreen) this.onFullscreen(this.fs);
    });
  }
  /** Rebuild the key translation from the saved bindings: bound key -> the action's default code. */
  rebind() {
    this.map = new Map(); this.dead = new Set();
    for (const [id, , def] of ACTIONS) this.map.set(keyOf(id), def);
    for (const [, , def] of ACTIONS) if (!this.map.has(def)) this.dead.add(def);       // a default key the player moved away from does nothing
    this.keys.clear(); this.pressedSet.clear();
  }
  logical(code) { const m = this.map.get(code); return m !== undefined ? m : this.dead.has(code) ? null : code; }
  /** Ctrl is only a safe game key when the browser delivers Ctrl+W & co. to the page: Chromium in page fullscreen. */
  get ctrlSafe() { return this.fs && this.kbLock; }
  setGuard(on) { this.guard = on; this._syncKb(); }
  _syncKb() {
    if (!this.kbLock) return;
    try {
      if (this.fs && this.guard) { const p = navigator.keyboard.lock(['Escape']); if (p && p.catch) p.catch(() => {}); }   // short Esc → page (pause), hold Esc → leave fullscreen
      else navigator.keyboard.unlock();
    } catch { /* ignore */ }
  }
  fullscreen(on) {
    try {
      if (on && !document.fullscreenElement && this.fsSupported) { const p = document.documentElement.requestFullscreen({ navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); }
      else if (!on && document.fullscreenElement) { const p = document.exitFullscreen(); if (p && p.catch) p.catch(() => {}); }
    } catch { /* ignore */ }
  }
  lock() {
    if (this.locked) return;
    try { const p = this.canvas.requestPointerLock({ unadjustedMovement: true }); if (p && p.catch) p.catch(() => { try { const q = this.canvas.requestPointerLock(); if (q && q.catch) q.catch(() => {}); } catch { /* ignore */ } }); }
    catch { try { this.canvas.requestPointerLock(); } catch { /* ignore */ } }
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  down(code) { return this.keys.has(code); }
  pressed(code) { return this.pressedSet.has(code); }
  endFrame() { this.pressedSet.clear(); this.btnPressed.fill(false); this.dx = this.dy = 0; this.wheel = 0; }
}
