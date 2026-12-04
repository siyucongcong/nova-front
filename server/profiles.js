// Player progression (per-hero xp / level / talents), persisted to data/profiles.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HEROES, TALENTS, MAX_LEVEL, xpForLevel, spentPoints, talentBlocked } from '../shared/config.js';

export class Profiles {
  constructor(file) {
    this.file = file;
    this.data = {};
    this.dirty = false;
    try { this.data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
    setInterval(() => this.flush(), 5000).unref();
  }

  static newToken() { return crypto.randomBytes(16).toString('hex'); }

  get(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token)) token = Profiles.newToken();
    let p = this.data[token];
    if (!p) { p = this.data[token] = { heroes: {}, created: Date.now() }; this.dirty = true; }
    for (const id in HEROES) if (!p.heroes[id]) p.heroes[id] = { xp: 0, level: 1, talents: {}, kills: 0 };
    return { token, profile: p };
  }

  heroView(profile, heroId) {
    const h = profile.heroes[heroId];
    return { hero: heroId, xp: h.xp, level: h.level, next: xpForLevel(h.level), talents: h.talents, points: h.level - 1 - spentPoints(h.talents), kills: h.kills };
  }

  // Returns number of levels gained.
  addXp(profile, heroId, amount) {
    const h = profile.heroes[heroId];
    let gained = 0;
    h.xp += amount;
    while (h.level < MAX_LEVEL && h.xp >= xpForLevel(h.level)) { h.xp -= xpForLevel(h.level); h.level++; gained++; }
    if (h.level >= MAX_LEVEL) h.xp = Math.min(h.xp, xpForLevel(h.level));
    this.dirty = true;
    return gained;
  }

  learn(profile, heroId, nodeId) {
    const h = profile.heroes[heroId];
    const points = h.level - 1 - spentPoints(h.talents);
    if (talentBlocked(heroId, h.talents, points, nodeId)) return false;
    h.talents[nodeId] = (h.talents[nodeId] | 0) + 1;
    this.dirty = true;
    return true;
  }

  respec(profile, heroId) {
    profile.heroes[heroId].talents = {};
    this.dirty = true;
  }

  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data));
      fs.renameSync(this.file + '.tmp', this.file);
    } catch (e) { console.error('[profiles] save failed:', e.message); }
  }
}

export const validHero = (id) => (Object.prototype.hasOwnProperty.call(HEROES, id) && TALENTS[id] ? id : 'vanguard');
