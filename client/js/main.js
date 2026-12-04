// NOVA FRONT client entry: boot, main loop, network event wiring.
//
// The page starts as the lobby alone (menus, hero roster, a key-art backdrop: ui/backdrop.js). The battlefield — terrain,
// buildings, characters, effects, HUD — is built by loadWorld() when a battle is entered, once per page.
import * as THREE from 'three';
import { createWorld } from '/shared/world.js';
import { BUILD, computeStats, FLAG, WEAPONS, TEAMS, NPC_ID_BASE, TANK, HEROES, MAPS } from '/shared/config.js';
import { clamp } from '/shared/util.js';
import { settings, saveSettings, crashNotice, heartbeat } from './settings.js';
import { Input } from './input.js';
import { Net } from './net.js';
import { AudioFx } from './audio.js';
import { Gfx } from './gfx/renderer.js';
import { buildTextures, setAnisotropy } from './gfx/textures.js';
import { createEnvironment } from './gfx/environment.js';
import { createTerrain } from './gfx/terrain.js';
import { createScenery } from './gfx/scenery.js';
import { createFixtures } from './gfx/fixtures.js';
import { loadCharacters, CharacterRenderer } from './gfx/characters.js';
import { TankManager } from './gfx/tanks.js';
import { Fx } from './gfx/fx.js';
import { Player } from './game/player.js';
import { TankCtl } from './game/tankctl.js';
import { Airstrike } from './game/airstrike.js';
import { HeroGame, makeKit, Kit } from './game/heroes.js';
import { createCity } from './gfx/city.js';
import { Hud } from './ui/hud.js';
import { sides, SIDE } from './sides.js';
import { Feedback } from './ui/feedback.js';
import { Menus } from './ui/menus.js';
import { Backdrop, promoOf } from './ui/backdrop.js';

const $ = (id) => document.getElementById(id);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fatal = (e) => { const f = $('fatal'); f.classList.remove('hidden'); f.textContent = '启动失败：' + (e && e.stack ? e.stack : e); console.error(e); };
let starting = true;      // true while the page starts and while a battlefield is being built: an error then is fatal and is shown
window.addEventListener('error', (e) => { if (starting) fatal(e.error || e.message); });
window.addEventListener('unhandledrejection', (e) => { if (starting) fatal(e.reason); });

const game = {
  settings, time: 0, mode: 'lobby', stats: computeStats('vanguard', {}), tmpV: new THREE.Vector3(), deathT: 0, deathBy: '', killed: false, whizT: 0, view: null,       // killed: the local player was shot down and waits for the redeploy (the only time the death screen shows)
  heroId: 'vanguard', kit: null, kitTeam: -1, pendingHero: null,      // the local player's hero: its kit (game/kit.js) and what he asked to become at the next respawn
  world: null, ready: false, mapId: 'village',                        // the battlefield that is built (none until a battle is entered) / the one chosen in the lobby
  tankState(tk) { return this.tankctl.active && tk.id === this.tankctl.id ? this.tankctl.s : tk; },

  /** The lobby's battlefield picker: only the picture changes (at once). What is built is decided when a battle is entered. */
  selectMap(id) {
    if (!MAPS[id] || id === this.mapId) return;
    this.mapId = id; this.net.map = id; settings.map = id; saveSettings();
    if (this.backdrop) this.backdrop.show(id);
    this.menus.setMap(id);
    try { const u = new URL(location.href); u.searchParams.set('map', id); u.searchParams.delete('auto'); history.replaceState(null, '', u); } catch { /* the address bar is not essential */ }
  },
  /** Where a join will end up, asked before anything is built so that the right battlefield is: { code, map }. */
  async whichRoom(code) {
    let map = this.mapId;
    try {
      const r = await (await fetch('/api/rooms', { cache: 'no-store' })).json(), open = r.rooms.filter((x) => x.players < r.max), most = (l) => l.reduce((a, b) => (!a || b.players > a.players ? b : a), null);
      // a named room is on the battlefield it was opened on; quick match follows the server's own rule (server/main.js matchRoom)
      const x = code ? r.rooms.find((k) => k.code === code) : most(open.filter((k) => k.map === map)) || most(open.filter((k) => k.players > 0));
      if (x) { map = x.map; code = x.code; }
    } catch { /* offline: connecting says so */ }
    return { code, map: MAPS[map] ? map : 'village' };
  },
  /** One battlefield per page: the other one gets a fresh page, which goes straight back into the room (see boot). */
  reloadInto(map, code, name) {
    try { sessionStorage.setItem('nf_rejoin', JSON.stringify({ code: code || '', name: name || '' })); } catch { /* then the lobby comes up on that battlefield */ }
    this.loader(true, map);
    const u = new URL(location.href); u.searchParams.set('map', map); u.searchParams.delete('auto'); location.replace(u);
    return new Promise(() => {});
  },
  /** The screen shown while a battlefield is built: its picture, its name, the progress bar. */
  loader(on, map) {
    const b = $('boot');
    if (!on) { b.classList.add('done'); b.classList.remove('ready'); $('boot-go').classList.add('hidden'); return; }
    $('boot-art').style.backgroundImage = `url("${promoOf(map).img}")`; $('boot-art').style.backgroundPositionX = `${promoOf(map).anchor * 100}%`;
    $('boot-map').textContent = MAPS[map] ? MAPS[map].name : map;
    if (b.classList.contains('done') || !b.classList.contains('enter')) { $('boot-fill').style.width = '0%'; $('boot-msg').textContent = '准备战场…'; }
    b.classList.add('enter'); b.classList.remove('done', 'ready');
  },
  /** The browser hands over the mouse and fullscreen only right after a click: when building outlasted the click, ask for one more. */
  gate() {
    if (this.demo || this.noGate || !navigator.userActivation || navigator.userActivation.isActive) return Promise.resolve();
    return new Promise((res) => {
      const b = $('boot'), go = $('boot-go');
      b.classList.add('ready'); go.classList.remove('hidden'); try { go.focus(); } catch { /* not focusable yet */ }
      go.onclick = () => { go.onclick = null; go.classList.add('hidden'); b.classList.remove('ready'); this.audio.init(); res(); };
    });
  },

  async join(code, name) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);      // (as the server reads it)
    const to = await this.whichRoom(code);
    if (this.world && this.world.map !== to.map) return this.reloadInto(to.map, to.code, name);
    let m;
    try {
      if (!this.ready) {                                 // first battle on this page: build the battlefield now
        const shown = !$('boot').classList.contains('done');
        this.loader(true, to.map); if (!shown) await sleep(300);
        await loadWorld(to.map); await this.gate();
      }
      this.net.map = this.world.map;                     // (a room opened by this join is on the battlefield that is built)
      m = await this.net.connect(to.code, name || '', HEROES[settings.hero] ? settings.hero : 'vanguard');
      if (m.map && m.map !== this.world.map) { this.net.close(); return this.reloadInto(m.map, m.room, name); }      // (the room was on the other battlefield after all)
    } catch (e) { this.loader(false); throw e; }
    this.selectMap(this.world.map);
    sides.set(m.team); this.hud.setSide();      // own side green, the other side red, whichever team this is (sides.js)
    this.player.alive = false; this.killed = false; this.deathT = 0; this.deathBy = ''; this.tankctl.id = -1; this.tanks.clear(); this.heroes.reset(); this.pendingHero = null;
    // the first 'sp' comes with the server's next tick; the loading picture (if it is up) stays until then
    const spawned = new Promise((r) => { this._onSpawn = r; setTimeout(r, 5000); }).finally(() => this.loader(false));
    this.setProfile(m.profile);
    this.setHero(m.profile.hero || 'vanguard', m.team, true);
    if (m.build !== BUILD) this.tip('⚠ 服务器进程还是旧版本（更新文件后没有重启）：门窗破坏、昼夜等不会正常工作。<br>请在运行服务器的窗口按 <kbd>Ctrl</kbd>+<kbd>C</kbd> 结束它，再重新启动（双击 start.bat 或运行 node server/index.js）。', 40);
    // doors and windows as the room has them right now
    this.world.resetFittings(); for (const i of m.doors || []) this.world.breakDoor(i, true); for (const i of m.wins || []) this.world.breakWindow(i, true); this.fixtures.sync();
    // Stay on the lobby until the server has put us on the field: a frame of the battlefield before that would be drawn from the
    // map's origin with a soldier who is not alive yet (it used to flash the death screen).
    await spawned; this._onSpawn = null;
    if (!this.net.joined) throw new Error('与服务器的连接已断开');               // the connection went away while we waited
    this.hud.setRoom(m.room); this.hud.setMode(false); this.hud.death(false); this.hud.show(true); this.fb.reset(true);
    $('callsign').textContent = name || ''; $('hero-name').style.color = SIDE.ally;
    this.menus.showLobby(false); this.mode = 'play';
    this.hud.banner(TEAMS[m.team].name, `你已加入 ${TEAMS[m.team].tag} · 房间 ${m.room}`, 3.5);
    this.unlockedT = 0; this.input.setGuard(true); this.input.lock();
    if (settings.fullscreen && !this.demo && !this.input.fs) { this.fsT = performance.now(); this.input.fullscreen(true); }
    if (!this.demo) heartbeat(true, this.gfx.qualityName);
  },
  leave(msg) {
    this.net.close(); this.mode = 'lobby'; this.input.unlock(); this.input.setGuard(false); heartbeat(false);
    this.hud.show(false); this.hud.death(false); this.hud.scoreboard(false); this.fb.reset();
    this.menus.showPause(false); $('talents').classList.add('hidden'); $('settings').classList.add('hidden'); this.menus.closeHeroPick();
    this.menus.showLobby(true); this.menus.msg(msg || '');
    this.tanks.clear(); this.audio.loop('shield', false); this.audio.loop('tank', false);
    this.kit.stow(); this.heroes.reset(); this.pendingHero = null;
    if (this.view) this.view.setVisible(false);
    this.gfx.grade.uniforms.uDamage.value = 0; this.gfx.grade.uniforms.uDesat.value = 0; this.gfx.grade.uniforms.uDash.value = 0;
  },
  resume() {
    this.menus.showPause(false); this.unlockedT = 0; this.input.lock();
    // browsers without keyboard lock drop out of fullscreen on every Esc: go back in when the player returns
    if (settings.fullscreen && !this.input.fs && !this.input.kbLock && !this.demo) { this.fsT = performance.now(); this.input.fullscreen(true); }
  },
  /** a short notice: on the announcer strip when the feedback module is there, as a tip line otherwise */
  notice(kicker, main, sub, o = {}) { if (this.fb && this.fb.notice) this.fb.notice(kicker, main, sub, o); else this.tip(`${main} · ${sub}`, o.dur || 4); },
  tip(html, dur = 4) { const e = $('tip'); e.innerHTML = html; e.classList.add('on'); clearTimeout(this.tipTimer); this.tipTimer = setTimeout(() => e.classList.remove('on'), dur * 1000); },
  onOverlay() { if (this.mode === 'play') this.input.unlock(); },
  onOverlayClosed() { if (this.mode === 'play' && !this.menus.anyOverlay) this.input.lock(); },
  applySettings() { this.audio.setVolume(settings.volume); },
  /** the profile of the hero being played: { hero, xp, level, next, talents, points, kills } */
  setProfile(p) {
    const id = HEROES[p.hero] ? p.hero : 'vanguard';
    this.profile = p; this.stats = computeStats(id, p.talents);
    if (this.mode === 'play' && id !== this.heroId) this.setHero(id);          // (a change of hero comes with its profile, just before the respawn)
    this.hud.setProfile(p); this.menus.setProfile(p);
  },
  /** Become another hero: the old kit and its first-person view go, the new ones take over. */
  setHero(id, team = this.net.team, force = false) {
    if (!HEROES[id]) id = 'vanguard';
    if (!force && this.heroId === id && this.kitTeam === team && this.view) return;
    const pl = this.player;
    this.kit.dispose(); this.audio.loop('shield', false);
    this.heroId = id; this.kitTeam = team;
    this.kit = makeKit(this, id, team); this.view = this.kit.view;
    this.view.setVisible(this.mode === 'play' && pl.alive && !this.tankctl.active);
    pl.shieldUp = false; pl.dashT = 0; pl.superAir = false; pl.reloadT = -1; pl.meleeT = -1;
    if (pl.alive) { pl.ammo = pl.magSize; this.kit.spawn(pl); }
    this.hud.setHero(id);
  },
  /** ask the server for another hero (in the own camp it happens on the spot, anywhere else at the next respawn) */
  askHero(id) { if (this.mode === 'play' && HEROES[id]) this.net.send({ t: 'hero', id }); },

  /** A wooden window shutter gives way (side: +1 struck from outside). `mine`: this player went through it bodily — tell the server. */
  smashWindow(i, u = 0, v = 0, side = 1, big = 0, mine = false) {
    const g = this.world.windows[i];
    if (!g || g.broken) return;
    this.world.breakWindow(i, true); this.fixtures.smash('win', i, u, v, side, big);
    this.audio.woodBreak(g.x, g.y, g.z, 0.7);
    if (mine) this.net.send({ t: 'win', i });
  },
  // ---------------------------------------------------------------- server events
  onEvents(list) {
    const { net, fx, audio, hud, fb, player, world } = this, cam = this.gfx.camera.position;
    for (const e of list) {
      switch (e[0]) {
        case 's': {
          if (e[1] === net.id) break;
          const s = net.soldiers.get(e[1]);
          if (!s) break;
          let ox, oy, oz;
          const tk = e[5] === 1 ? this._tankOf(e[1]) : null;
          if (tk) { const v = this.tanks.tanks.get(tk.id); if (v) { v.muzzle(this.tmpV); ox = this.tmpV.x; oy = this.tmpV.y; oz = this.tmpV.z; } }
          if (ox === undefined) { if (s.muzzle && s.drawn === this.frame - 1) { ox = s.muzzle.x; oy = s.muzzle.y; oz = s.muzzle.z; } else { ox = s.x - Math.sin(s.yaw) * 0.6; oy = s.y + (s.flags & FLAG.CROUCH ? 0.95 : 1.4); oz = s.z - Math.cos(s.yaw) * 0.6; } }
          const dx = e[2] - ox, dy = e[3] - oy, dz = e[4] - oz, len = Math.hypot(dx, dy, dz) || 1, ux = dx / len, uy = dy / len, uz = dz / len;
          let arrive = null;
          if (Math.hypot(e[2] - cam.x, e[4] - cam.z) < 110) {
            const h = world.raycast(ox, oy, oz, ux, uy, uz, len + 0.4);
            if (h && h.t > len - 0.8) { const hx = h.x, hy = h.y, hz = h.z, nx = h.nx, ny = h.ny, nz = h.nz, k = h.k, mark = !(h.o && (h.o.door !== undefined || h.o.win !== undefined)); arrive = () => { fx.impact(hx, hy, hz, nx, ny, nz, k, mark); audio.impact(hx, hy, hz, k === 3); }; }   // (no bullet holes on doors: they would hang in the air once the door is gone)
          }
          fx.tracer(ox, oy, oz, e[2], e[3], e[4], arrive); fx.muzzle(ox, oy, oz, ux, uy, uz);
          audio.shot(false, ox, oy, oz, !!tk);
          if (s.team !== net.team && this.time - this.whizT > 0.12) { // near-miss crack
            const t = clamp(((cam.x - ox) * ux + (cam.y - oy) * uy + (cam.z - oz) * uz), 0, len), d = Math.hypot(ox + ux * t - cam.x, oy + uy * t - cam.y, oz + uz * t - cam.z);
            if (d < 2.4 && t > 6) { audio.whiz(); this.whizT = this.time; }
          }
          break;
        }
        case 'h': { const tgt = net.soldiers.get(e[1]); if (tgt) tgt.lastHit = this.time; hud.hitmarker(!!e[3], !!e[4]); audio.hit(!!e[3], !!e[4]); if (e[4] && e[1] < 0) fb.tankKill(); break; }
        case 'd': { fb.damage(e[1], e[2], e[3]); if (this.tankctl.active) this.tankctl.shake = Math.max(this.tankctl.shake, 0.5); else player.addShake(Math.min(0.6, 0.15 + e[1] / 80)); break; }
        case 'k': {
          const [, kid, vid, w, hs] = e;
          fb.kill(kid, vid, w, !!hs);
          if (w === 'crush') { const v = vid === net.id ? player.pos : net.soldiers.get(vid); if (v) { fx.bodyHit(v.x, v.y + 0.8, v.z); audio.bash(v.x, v.y + 0.8, v.z); } }   // run over by a tank: a thud where it happened
          hud.feed(kid ? net.nameOf(kid) : '战场', kid ? net.teamOf(kid) : 0, net.nameOf(vid), net.teamOf(vid), w, hs, kid === net.id || vid === net.id);
          if (vid === net.id) { player.alive = false; this.killed = true; this.deathT = 5; this.deathBy = kid ? (w === 'crush' ? `被 ${net.nameOf(kid)} 的坦克碾压` : `被 ${net.nameOf(kid)} 击杀`) : '阵亡'; if (this.tankctl.active) { this.tankctl.exit(false); hud.setMode(false); } this.kit.dead(); if (this.view) this.view.setVisible(false); audio.loop('shield', false); }
          break;
        }
        case 'r': {
          const b = e[1] === net.id ? null : net.soldiers.get(e[1]), sh = net.soldiers.get(e[2]);
          let x, y, z, team;
          if (e[1] === net.id) { const c = this.gfx.camera; c.getWorldDirection(this.tmpV); x = c.position.x + this.tmpV.x * 0.7; y = c.position.y - 0.15 + this.tmpV.y * 0.7; z = c.position.z + this.tmpV.z * 0.7; team = net.team; if (this.view) this.view.shieldHit(sh); player.addShake(0.2); }
          else if (b) { x = b.x - Math.sin(b.yaw) * 0.6; y = b.y + 1.25; z = b.z - Math.cos(b.yaw) * 0.6; team = b.team; this.soldiers.shieldHit(e[1], sh, e[3]); } else break;      // (e[3]: the energy left in it, 0..1)
          fx.shieldSpark(x, y, z, team, e[1] === net.id); audio.deflect(x, y, z, e[1] === net.id);
          if (sh) fx.tracer(x, y, z, sh.x, sh.y + 1.2, sh.z, null);
          break;
        }
        case 'sb': {      // somebody's shield ran out of energy: it shatters (the own one is seen to by the view)
          const b = e[1] === net.id ? null : net.soldiers.get(e[1]);
          if (b) { this.soldiers.shieldBreak(e[1]); fx.shieldSpark(b.x - Math.sin(b.yaw) * 0.6, b.y + 1.25, b.z - Math.cos(b.yaw) * 0.6, b.team); }
          break;
        }
        case 'x': fx.explosion(e[1], e[2], e[3], e[4]); audio.explosion(e[1], e[2], e[3], e[4]); break;
        case 'kn': {                                     // somebody else swung a knife (our own swing is played locally)
          const s = net.soldiers.get(e[1]);
          if (e[1] === net.id) { if (e[2] === 3) this.heroes.repaired(); break; }      // (3: the wrench mended something)
          if (!s) break;
          s.meleeT = game.time; audio.swing(s.x, s.y + 1.3, s.z);
          if (e[2] === 1) audio.stab(s.x - Math.sin(s.yaw) * 1.2, s.y + 1.2, s.z - Math.cos(s.yaw) * 1.2);
          else if (e[2] === 3) this.heroes.snd.repair(s.x - Math.sin(s.yaw) * 1.2, s.y + 1.1, s.z - Math.cos(s.yaw) * 1.2);
          break;
        }
        case 'dh': { const d = world.doors[e[1]]; if (d && !d.broken) { this.fixtures.hit('door', e[1], e[2], e[3], e[4], e[5]); if (e[2] <= 55) audio.woodBreak(d.x, d.y, d.z, 0.45); } break; }
        case 'db': { const d = world.doors[e[1]]; if (d && !d.broken) { world.breakDoor(e[1], true); this.fixtures.smash('door', e[1], e[2], e[3], e[4], e[5]); fx.splinters(d, e[4]); audio.woodBreak(d.x, d.y, d.z, 1); } break; }
        case 'wh': { const g = world.windows[e[1]]; if (g && !g.broken) this.fixtures.hit('win', e[1], 100, e[3], e[4], e[5]); break; }
        case 'wb': this.smashWindow(e[1], e[2], e[3], e[4], e[5]); break;
        case 'fr': world.resetFittings(); this.fixtures.sync(); break;
        case 'tc': {
          if (this.tankctl.active && e[1] === this.tankctl.id) break;
          const c = WEAPONS.tankCannon; fx.shell(e[2], e[3], e[4], e[5], e[6], e[7], c.speed, c.gravity); fx.muzzle(e[2], e[3], e[4], e[5], e[6], e[7], true); audio.cannon(false, e[2], e[3], e[4]);
          const v = this.tanks.tanks.get(e[1]); if (v) v.recoil = 1;
          break;
        }
        case 'g': { const s = net.soldiers.get(e[1]); if (s) fx.grenade(s.x, s.y + 1.5, s.z, e[2], e[3], e[4], e[5]); break; }
        case 'ab': {
          if (e[1] === net.id) break;
          const s = net.soldiers.get(e[1]); if (!s) break;
          if (e[2] === 0) { s.dashFx = 0.45; audio.bash(s.x, s.y, s.z); } else if (e[2] === 1) fx.dustRing(s.x, s.y, s.z, 3, false); else { fx.dustRing(s.x, s.y, s.z, 6, true); audio.explosion(s.x, s.y, s.z, 0); }
          break;
        }
        case 'sp': player.spawn(e[1], e[2], e[3], e[4]); this.killed = false; if (this._onSpawn) this._onSpawn(); hud.death(false); fb.spawned(); if (this.view) this.view.setVisible(true); hud.setMode(false); if (this.tankctl.active) this.tankctl.exit(false); break;
        case 'tk': if (e[1] >= 0) { this.kit.stow(); this.tankctl.enter(e[1]); hud.setMode(true); hud.banner('主战坦克', 'WASD 驾驶 · 鼠标瞄准 · LMB 主炮 · RMB 机枪', 3); } else { this.tankctl.exit(true); hud.setMode(false); } break;
        case 'td': { // a tank was destroyed: it is rebuilt in its bay of the supply depot
          const tk = net.tanks.get(e[1]); if (!tk) break;
          tk.alive = false; tk.respawn = e[2] || TANK.respawn;
          if (tk.team === net.team) this.notice('坦克补给站', '我方坦克被击毁', `${tk.respawn} 秒后在 ${tk.bay + 1} 号车位重新部署`, { cls: 'bad', sound: 3 });
          break;
        }
        case 'tr': { // ... and is back
          const tk = net.tanks.get(e[1]), h = tk && hud.bayOf(tk); if (!h) break;
          fx.dustRing(h.x, h.y, h.z, 5, false);
          if (tk.team === net.team) this.notice('坦克补给站', '坦克已重新部署', `${tk.bay + 1} 号车位 · 可以上车`, { cls: 'gold', sound: 0 });
          break;
        }
        case 'xp': fb.xp(e[1]); break;
        case 'as': this.air.onEvent(e); break;      // air raid: alert / bombing / all clear
        case 'lv': hud.banner('等级提升', `${HEROES[this.heroId].name} LV ${e[1]} · 获得 1 点技能点  [T] 打开天赋树`, 4); audio.levelUp(); break;
        default: this.heroes.onEvent(e);            // hero weapons and abilities: game/heroes.js
      }
    }
  },
  _tankOf(soldierId) { for (const t of this.net.tanks.values()) if (t.driver === soldierId && t.occupied) return t; return null; },
};

// ---------------------------------------------------------------- start-up: the lobby only
async function boot() {
  const params = new URLSearchParams(location.search), canvas = $('view');
  game.demo = params.has('demo');
  game.todFixed = params.has('tod') ? Number(params.get('tod')) : null;      // ?tod=0..1 pins the time of day (testing)
  game.noGate = params.has('auto');
  game.liveLobby = game.demo && !params.has('auto');      // ?demo alone: the lobby over the live 3D scene, as it used to be (the test tools drive that camera)
  game.mapId = MAPS[params.get('map')] ? params.get('map') : MAPS[settings.map] ? settings.map : 'village';      // ?map=bund, else what was chosen last time
  game.input = new Input(canvas); game.net = new Net(); game.net.map = game.mapId; game.audio = new AudioFx(); game.audio.vol = settings.volume;
  game.menus = new Menus(game);
  if (!game.liveLobby) game.backdrop = new Backdrop($('lobby-bg'), game.mapId, $('lobby-cap'));      // key art + a light shader instead of a 3D scene
  else { $('lobby-bg').style.display = 'none'; $('lobby-cap').style.display = 'none'; }
  game.net.on.events = (l) => game.onEvents(l);
  game.net.on.profile = (p) => game.setProfile(p);
  game.net.on.roster = () => game.fb.roster();
  game.net.on.close = () => game.leave('与服务器的连接已断开');
  game.input.onLockChange = (locked) => {
    if (game.mode !== 'play') { if (locked) game.input.unlock(); return; }      // (the lock was granted after the battle was already left: hand the mouse back)
    if (locked) { game.menus.showPause(false); $('settings').classList.add('hidden'); $('talents').classList.add('hidden'); $('heropick').classList.add('hidden'); game.audio.init(); }
    else if (!game.menus.anyOverlay && !game.demo && performance.now() - (game.fsT || -1e9) > 1200) game.menus.showPause(true);   // (a fullscreen switch may drop the lock: the watchdog below decides)
  };
  // ---- keep the tab alive: fullscreen + keyboard lock, close confirmation, crash bookkeeping
  const fsLabel = () => { $('btn-p-fs').textContent = game.input.fs ? '退出全屏' : '进入全屏'; $('btn-p-fs').classList.toggle('hidden', !game.input.fsSupported); };
  fsLabel();
  game.input.onFullscreen = () => { game.fsT = performance.now(); fsLabel(); if (game.mode === 'play' && !game.input.locked && !game.menus.anyOverlay) game.input.lock(); };
  game.input.onCtrlBlocked = () => game.tip('窗口模式下 <kbd>Ctrl</kbd>+<kbd>W</kbd> 会关闭标签页 —— 下蹲请用 <kbd>C</kbd>，或按 <kbd>F11</kbd> 全屏后再用 Ctrl', 6);
  window.addEventListener('beforeunload', (e) => { if (game.mode === 'play' && !game.demo && !game.allowUnload) { e.preventDefault(); e.returnValue = ''; } });
  window.addEventListener('pagehide', () => heartbeat(false));
  document.addEventListener('visibilitychange', () => { if (document.hidden) heartbeat(false); });
  canvas.addEventListener('click', () => { game.audio.init(); if (game.mode === 'play' && !game.input.locked && !game.menus.anyOverlay) game.input.lock(); });
  $('set-gpu').textContent = '当前画质档：' + settings.quality;
  window.__game = game; window.__lobby = true; starting = false;

  // straight into a battle, without the lobby: a room on the other battlefield was joined (game.reloadInto), or ?auto=ROOM (dev helper)
  let rj = null; try { rj = JSON.parse(sessionStorage.getItem('nf_rejoin') || 'null'); sessionStorage.removeItem('nf_rejoin'); } catch { /* ignore */ }
  const direct = params.has('auto') ? { code: params.get('auto'), name: params.get('name') || 'Tester' } : rj && typeof rj.code === 'string' ? rj : null;
  if (direct) {
    game.loader(true, game.mapId);
    try { await game.join(direct.code, direct.name); return; } catch (e) { game.loader(false); game.menus.showLobby(true); game.menus.msg(e.message || '加入失败'); return; }
  }
  if (game.liveLobby) await loadWorld(game.mapId);
  $('boot').classList.add('done');
  game.menus.showLobby(true); if (crashNotice) game.menus.msg(crashNotice);
}

// ---------------------------------------------------------------- a battlefield: built when a battle is entered, once per page
let building = null;
function loadWorld(mapId) { return (building ||= buildWorld(mapId).catch((e) => { fatal(e); throw e; })); }
async function buildWorld(mapId) {
  starting = true;
  const step = async (pct, msg) => { $('boot-fill').style.width = pct + '%'; $('boot-msg').textContent = msg; await nextFrame(); await nextFrame(); };
  const canvas = $('view');
  await step(5, '生成战场地形…');
  const world = (game.world = createWorld(undefined, mapId));
  await step(22, '启动渲染器…');
  const gfx = (game.gfx = new Gfx(canvas, settings.quality));
  setAnisotropy(Math.min(8, gfx.maxAniso));
  await step(30, '合成材质贴图…');
  const T = (game.T = buildTextures());
  await step(52, '布置天空与光照…');
  const env = (game.env = createEnvironment(gfx, world));
  await step(60, '铺设地表与植被…');
  const terrain = (game.terrain = createTerrain(world, T, gfx)); gfx.scene.add(terrain.group);
  await step(74, '修筑战壕、建筑与军营…');
  const scenery = (game.scenery = createScenery(world, T, gfx)); gfx.scene.add(scenery.group); env.addLampOccluders(scenery.group);
  const fixtures = (game.fixtures = createFixtures(world, T)); gfx.scene.add(fixtures.group);
  const city = (game.city = world.map === 'bund' ? createCity(world, T, gfx, scenery.mats) : null); if (city) gfx.scene.add(city.group);
  await step(88, '集结部队…');
  game.soldiers = new CharacterRenderer(gfx.scene, await loadCharacters(), { shadowRange: gfx.q.shadowRange });
  game.fx = new Fx(gfx, T, world, env);
  game.tanks = new TankManager(gfx.scene, T, world, game.fx);
  game.player = new Player(game); game.tankctl = new TankCtl(game);
  game.hud = new Hud(game); game.fb = new Feedback(game);
  game.air = new Airstrike(game);       // periodic air raid: alert panel, minimap lane, bombers (game/airstrike.js)
  game.heroes = new HeroGame(game);     // hero abilities as seen and heard on the battlefield (game/heroes.js)
  game.kit = new Kit(game, 'vanguard'); // (a stand-in until the first join builds the real one, with its first-person view)
  // friendly / spotted markers drawn as screen-sized points above heads
  const MK = 96, mkGeo = new THREE.BufferGeometry();
  mkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MK * 3), 3)); mkGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MK * 3), 3));
  const markers = new THREE.Points(mkGeo, new THREE.PointsMaterial({ map: T.dot, size: 9, sizeAttenuation: false, vertexColors: true, transparent: true, depthTest: false, depthWrite: false, fog: false, opacity: 0.9, toneMapped: false }));
  markers.frustumCulled = false; markers.renderOrder = 20; (gfx.fxScene || gfx.scene).add(markers);   // (with the smoke, so that smoke never hides them)
  const tc = [new THREE.Color(SIDE.ally), new THREE.Color(SIDE.foe)];      // [own side, the other side], never the faction colours (sides.js)

  game.fx.onShake = (a) => { if (game.tankctl.active) game.tankctl.shake = Math.max(game.tankctl.shake, a); else game.player.addShake(a); };
  const reload = (lower) => {
    const order = ['low', 'medium', 'high', 'ultra'], i = order.indexOf(gfx.qualityName);
    if (lower && i > 0) { settings.quality = order[i - 1]; saveSettings(); }
    game.allowUnload = true; heartbeat(false); location.reload();
  };
  $('btn-gpu-reload').addEventListener('click', () => reload(false)); $('btn-gpu-lower').addEventListener('click', () => reload(true));
  gfx.onContextLost = () => {
    game.input.unlock(); $('gpu-lost').classList.remove('hidden');
    $('gpu-msg').textContent = gfx.lostCount > 1 ? '图形设备再次被浏览器收回，多半是显存不足或显卡驱动不稳定。建议降低画质后重新加载。' : '显卡驱动或显存出现问题，浏览器收回了图形设备。正在尝试恢复…';
  };
  gfx.onContextRestored = () => { $('gpu-lost').classList.add('hidden'); if (game.mode === 'play') game.menus.showPause(true); };
  $('set-gpu').textContent = (gfx.gpuName ? '显卡：' + gfx.gpuName.replace(/^ANGLE \((.*)\)$/, '$1') + '　' : '') + '当前画质档：' + gfx.qualityName;

  await step(92, '载入高清材质…');      // (the scanned textures used to arrive while the lobby orbited the scene: wait for them here, but not for long)
  if (scenery.hdReady && !game.liveLobby) await Promise.race([Promise.resolve(scenery.hdReady).catch(() => {}), sleep(6000)]);
  await step(96, '编译着色器…');
  gfx.camera.position.set(-150, 40, 90); gfx.camera.lookAt(0, 4, 0);
  env.update(gfx.camera, 0, 0.2); gfx.render(0.016, 0);
  await step(100, '就绪');
  game.ready = true; window.__booted = true; starting = false;

  // ---------------------------------------------------------------- main loop
  let last = performance.now();
  game.frame = 0;
  const pinfo = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, moveF: 1, moveR: 0, crouch: false, sprint: false, shield: false, aim: false, air: false, hero: true, team: 0, dead: -1, seed: 1, vault: false, melee: -1, tpl: null, ghost: 0, spin: 0, pose: null, left: false, emote: null, emoteId: 0 };
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = clamp((now - last) / 1000, 0.0005, 0.05); last = now;
    game.time += dt; game.frame++;
    const { net, input, hud, player, tankctl, fx, soldiers, tanks, heroes } = game, cam = gfx.camera;

    if (game.mode === 'play') {
      // never sit in a match with a free cursor and no menu; refresh the abnormal-exit heartbeat
      if (!input.locked && !game.menus.anyOverlay && !game.demo) { game.unlockedT = (game.unlockedT || 0) + dt; if (game.unlockedT > 0.6) game.menus.showPause(true); } else game.unlockedT = 0;
      if (!game.demo && now - (game.beatT || 0) > 1500) { game.beatT = now; heartbeat(true, gfx.qualityName); }
      net.update(dt);
      if (input.pressed('KeyT')) { if (game.menus.talentsOpen) game.menus.closeTalents(); else game.menus.openTalents(); }
      if (input.pressed('KeyH')) { if (game.menus.heroPickOpen) game.menus.closeHeroPick(); else game.menus.openHeroPick(); }
      hud.scoreboard(input.down('Tab'));
      if (tankctl.active) { tankctl.update(dt); game.kit.tick(dt); } else player.update(dt);
      tankctl.updateShells(dt);
      if (!player.alive && game.killed) { game.deathT -= dt; hud.death(true, game.deathBy, 1 - game.deathT / 5, game.deathT); cam.position.y += dt * 0.6; }

      // ---- infantry
      soldiers.begin(cam, game.time);
      const mp = mkGeo.attributes.position.array, mc = mkGeo.attributes.color.array; let mk = 0;
      for (const e of net.soldiers.values()) {
        if (e.id === net.id) continue;
        if (e.flags & FLAG.INTANK || e.dead > 11.5) continue;
        const d2 = (e.x - cam.position.x) ** 2 + (e.z - cam.position.z) ** 2;
        if (d2 > 300 * 300) continue;
        if (e.kind >= 6) { if (e.flags & FLAG.ALIVE) heroes.fx.device(e, dt); continue; }      // a turret or a drone: it travels as a soldier, HeroFx draws it
        const sy = Math.sin(e.yaw), cy = Math.cos(e.yaw), alive = e.dead < 0;
        pinfo.x = e.x; pinfo.y = e.y; pinfo.z = e.z; pinfo.yaw = e.yaw; pinfo.pitch = e.pitch; pinfo.speed = e.speed; pinfo.moveF = -e.vx * sy - e.vz * cy; pinfo.moveR = e.vx * cy - e.vz * sy;
        pinfo.crouch = !!(e.flags & FLAG.CROUCH); pinfo.sprint = !!(e.flags & FLAG.SPRINT); pinfo.shield = !!(e.flags & FLAG.SHIELD);
        if (e.flags & FLAG.FIRING || e.ads) e.aimUntil = game.time + 1.6;
        pinfo.melee = alive && e.meleeT !== undefined && game.time - e.meleeT < 0.5 ? (game.time - e.meleeT) / 0.5 : -1;
        pinfo.vault = alive && pinfo.crouch && e.speed > 3.4;      // nobody crouch-walks that fast: they are climbing over something
        pinfo.aim = game.time < (e.aimUntil || 0); pinfo.air = alive && Math.abs(e.vy || 0) > 2.2 && e.y - world.groundAt(e.x, e.z, e.y + 0.3, 0.5) > 0.5;
        pinfo.hero = e.isPlayer; pinfo.team = e.team; pinfo.dead = e.dead; pinfo.seed = e.seed;
        heroes.look(e, pinfo, dt);                // which hero he is, and what that hero looks like right now
        soldiers.draw(e.id, pinfo, dt, (e.muzzle ||= new THREE.Vector3()));
        e.drawn = game.frame;
        if (e.dashFx > 0) { e.dashFx -= dt; fx.dashTrail(e.x, e.y, e.z, e.team); }
        const friendly = e.team === net.team, spot = !friendly && heroes.spotted(e);      // (in a beacon's light: marked through walls)
        if (alive && mk < MK && d2 < 170 * 170 && !heroes.hidden(e) && (friendly || spot || game.time - e.lastHit < 2.5)) {
          mp[mk * 3] = e.x; mp[mk * 3 + 1] = e.y + (pinfo.crouch ? 1.75 : 2.2); mp[mk * 3 + 2] = e.z;
          const c = tc[friendly ? 0 : 1], k = friendly ? 1 : spot ? 1.7 : 1.3; mc[mk * 3] = c.r * k; mc[mk * 3 + 1] = c.g * k; mc[mk * 3 + 2] = c.b * k; mk++;
        }
      }
      soldiers.end();
      mkGeo.setDrawRange(0, mk); mkGeo.attributes.position.needsUpdate = true; mkGeo.attributes.color.needsUpdate = true;

      // ---- tanks
      const states = [];
      for (const tk of net.tanks.values()) { const s = game.tankState(tk); states.push({ id: tk.id, team: tk.team, x: s.x, y: s.y, z: s.z, yaw: s.yaw, turretYaw: s.turretYaw, gunPitch: s.gunPitch, alive: tk.alive }); }
      tanks.update(states, dt, game.time);
      heroes.update(dt, cam);

      // ---- HUD
      const st = game.stats, own = tankctl.active ? net.tanks.get(tankctl.id) : null, kit = game.kit, fly = kit.drone || null;      // fly: the drone he is piloting
      hud.update(dt, {
        alive: player.alive, hp: net.self.hp, maxHp: net.self.maxHp || 1, shield: net.self.shield, shieldMax: st.shieldEnergy, broken: player.shieldBroken, shieldUp: player.shieldUp && !tankctl.active,
        ammo: player.ammo, mag: player.magSize, reloading: player.reloadT >= 0, spread: player.spread, ads: player.ads, sprint: player.sprinting,
        cdDash: player.cdDash, cdDashMax: st.dashCd, dashing: player.dashT > 0, cdJump: player.cdJump, cdJumpMax: st.superJumpCd, superAir: player.superAir, cdKnife: Math.max(0, player.meleeCd) / kit.knife.cooldown, knifing: player.meleeT >= 0,
        hero: game.heroId, abilities: kit.custom ? kit.abilities(player) : undefined, resource: kit.custom ? kit.resource(player) : null, noGun: kit.noGun, cross: kit.cross, hideCross: !!fly || !!kit.scoped,
        yaw: tankctl.active ? tankctl.aimYaw : fly ? fly.yaw : player.yaw, x: tankctl.active ? tankctl.s.x : fly ? fly.x : player.pos.x, z: tankctl.active ? tankctl.s.z : fly ? fly.z : player.pos.z,
        tank: tankctl.active, tankHp: own ? own.hp : 1, tankReload: tankctl.reload / WEAPONS.tankCannon.reload, tankYaw: tankctl.s.yaw, tankTurretRel: tankctl.s.turretYaw - tankctl.s.yaw, zoom: tankctl.zoom,
      });
      game.fb.update(dt, { yaw: tankctl.active ? tankctl.aimYaw : player.yaw, alive: player.alive, hp: net.self.hp / (net.self.maxHp || 1) });
      game.audio.listener(cam.position.x, cam.position.y, cam.position.z, tankctl.active ? tankctl.aimYaw : fly ? fly.yaw : player.yaw);
    } else if (!game.liveLobby) {
      // lobby: the backdrop picture is on screen (ui/backdrop.js) — the scene rests, nothing is simulated or drawn
      soldiers.clear(); mkGeo.setDrawRange(0, 0); input.endFrame();
      return;
    } else {
      // ?demo: the lobby of old, a slow orbit over the battlefield
      const a = game.time * 0.025 + 2.4;
      if (city) { cam.position.set(Math.cos(a) * 96, 30 + Math.sin(game.time * 0.05) * 5, 12 + Math.sin(a) * 58); cam.lookAt(0, 9, -6); }
      else { cam.position.set(Math.cos(a) * 82, 27 + Math.sin(game.time * 0.05) * 4, Math.sin(a) * 60); cam.lookAt(0, 5, 0); }
      cam.fov = 55; cam.updateProjectionMatrix();
      soldiers.clear(); mkGeo.setDrawRange(0, 0);
    }

    // time of day: shared by the room while playing, a slow showcase cycle in the lobby
    game.phase = game.todFixed != null ? game.todFixed : game.mode === 'play' ? net.dayPhase() : (0.16 + game.time / 240) % 1;
    env.update(cam, game.time, game.phase); scenery.setNight(env.night, gfx.scene.fog.tint); if (city) city.update(game.time, env.night, game.phase, cam);
    terrain.update(cam, game.time); scenery.update(game.time); fixtures.update(dt);
    for (const f of world.fires) { const fd = Math.hypot(f.x - cam.position.x, f.z - cam.position.z); if (fd > 280) continue; f.t = (f.t || 0) - dt; if (f.t > 0) continue; f.t = fd < 90 ? 0.07 : 0.18; fx.fire(f.x, f.y, f.z, f.s, fd < 90); }
    game.air.update(dt);
    fx.ambient(dt, cam, game.time); fx.update(dt, cam);
    gfx.render(dt, game.time);
    input.endFrame();
  }
  requestAnimationFrame(frame);
}

boot().catch(fatal);
