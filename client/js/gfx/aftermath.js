// What the fighting leaves in the air. Fx.explosion() draws the burst itself; this module keeps the place smoking afterwards
// and gives the battlefield its weather:
//   - a pall of dust: a few wide, soft clouds that swell out of each blast, hang over the place and drift off down the wind
//   - "sites": craters that go on smoking for a while (the bigger the blast, the taller the column and the longer it
//     lasts: a bomb's climbs well clear of the roofs for most of a minute, to be seen from across the map; a grenade's is
//     a thread for a few seconds). Some have a fire that burns down and sheds embers. Blasts close together share one
//     site, so an air raid's carpet of fifty bombs becomes a couple of dozen columns, not fifty
//   - battle haze: thin banks of smoke that drift through the streets. A little is always there (this is a battlefield);
//     every blast near the camera thickens it (this.haze, 0..1, fading over a minute or two). The environment reads the
//     same number to close the distance in (environment.js)
//   - ash sifting down around the camera while the haze is thick, and thin smoke from the cold wrecks
// All of it is drawn with the ordinary particle pools of fx.js, inside a budget. What costs frame rate is not the number
// of particles but the screen area of big translucent quads, so the rule throughout is "few and dense, not many and
// thin": the further away, the fewer and bigger the puffs; smoke that already fills the view (this.fill, measured a few
// times a second) gets no more added; a raid's bursts thin themselves out the same way (Fx.explosion). Measured on the
// worst case, a camera inside the lane of an air raid: about 12 screens of smoke quads at the peak (the effects before
// this module existed: 29), 3-5 afterwards. Nothing here moves the camera.
// settings.battleFx scales the amount (0.5 sparse, 1 standard, 1.5 dense; see comfort.js for the settings row).
import { KIND } from '/shared/world.js';
import { settings } from '../settings.js';
import { PUFF, WISP } from './puffs.js';

const MAX_SITES = 40;
const SMOKE_BUDGET = 44;      // smouldering puffs per second, all sites together
const FILL_MAX = 8;           // screens' worth of smoke quads in front of the camera at which the aftermath stops adding more
const rr = (a, b) => a + Math.random() * (b - a);
const puff = () => PUFF + ((Math.random() * 3) | 0);

export class Aftermath {
  constructor(fx, world) {
    this.fx = fx; this.world = world; this.sites = []; this.haze = 0;
    this.pall = 60;                                   // dust clouds that may be spent at once (refills)
    this.busy = 0;                                    // blasts near the camera in the last few seconds
    this.fill = 0; this.fillSoon = 0; this.fillT = 0; // how much of the screen the smoke covers now / will cover once the young puffs have grown (see _fill)
    this.acc = { bank: 0, ash: 0, wreck: 0 }; this.roofT = 0; this.roofed = false;
    this.q = fx.gfx && fx.gfx.qualityName === 'low' ? 0.6 : 1;
    this.fireChance = 0.34;
    this.cold = ((world.props && world.props.wreck) || []).filter((w) => !w.burn);
  }
  get density() { const v = settings.battleFx; return (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(2, v)) : 1) * this.q; }

  /** an explosion of scale k (0.75 grenade, 1.25 shell, 1.9 bomb) at (x, y, z); g: ground level there, d: metres from the camera, dust: colour of what it throws up */
  blast(x, y, z, k, g, d, dust) {
    const dens = this.density;
    if (dens <= 0 || d > 330) return;
    const w = this.world, S = this.fx.smoke;
    this.haze = Math.min(1, this.haze + (0.03 * k * k) / (1 + (d / 110) ** 2));
    // under a roof or below ground the smoke has nowhere to go: no column through the ceiling, less of everything
    const indoor = w.ceilingAt(x, z, y + 0.3) - y < 6 || y < g - 1.5;
    // the pall: a few wide, soft clouds of dust and smoke that swell out of the burst, hang over the place and drift off
    // down the wind (few and dense rather than many and thin: every large translucent quad costs fill rate)
    const reach = d < 70 ? 1 : d < 160 ? 0.6 : 0.3, thin = Math.max(0.7, Math.min(1, 1.2 - this.busy * 0.1));   // (a carpet of bombs: fewer each)
    this.busy += k / (1 + (d / 60) ** 2);
    let n = Math.min(this.pall | 0, Math.max(1, Math.round((indoor ? 1.3 : 2.1) * k * dens * reach * thin)));
    this.pall -= n; this.fillT = 0;
    for (; n > 0; n--) {
      const a = Math.random() * 6.283, r = rr(0.5, 2.6) * k, sp = rr(1.4, 4.2) * k * (indoor ? 0.4 : 1), sz = indoor ? rr(2.4, 3.4) : rr(4.6, 6.8) * k * (d < 70 ? 1 : 1.25);
      const tone = rr(0.6, 1), gy = 0.14 * tone;      // pulverised masonry and earth, greyed by the smoke mixed into it
      const j = S.emit(x + Math.cos(a) * r, Math.max(y, g) + sz * rr(0.2, 0.42), z + Math.sin(a) * r, Math.cos(a) * sp, rr(0.1, 0.5), Math.sin(a) * sp, rr(14, 21) * (0.35 + 0.4 * k) * (indoor ? 0.5 : 1), sz * 0.45, sz, dust[0] * tone * 0.7 + gy, dust[1] * tone * 0.7 + gy, dust[2] * tone * 0.7 + gy, rr(0.5, 0.68) * (k < 1 ? 0.8 : 1), puff(), -0.012, 0.85, 1.1);
      S.wind[j] = indoor ? 0 : 0.5; S.hold[j] = 0.4;
    }
    const R = 6.5 * k, life = (2 + 25 * (k - 0.2)) * rr(0.85, 1.2) * (indoor ? 0.6 : 1);
    let s = null, best = R * R;
    for (const o of this.sites) { const q = (o.x - x) ** 2 + (o.z - z) ** 2; if (q < best && Math.abs(o.y - g) < 4 && o.indoor === indoor) { best = q; s = o; } }
    if (s) { s.heat = Math.min(2.2, s.heat + 0.45 * k); s.age = Math.min(s.age, s.life * 0.2); s.k = Math.max(s.k, k); s.life = Math.max(s.life, life); return; }
    if (this.sites.length >= MAX_SITES) { let wi = 0, wv = -1; this.sites.forEach((o, i) => { const v = o.age / o.life; if (v > wv) { wv = v; wi = i; } }); this.sites.splice(wi, 1); }
    // one large blast in three leaves something burning (never indoors, never where it went off in the air)
    const fire = k > 1 && !indoor && y - g < 2 && Math.random() < this.fireChance ? rr(10, 22) : 0;
    this.sites.push({ x, y: Math.max(g, indoor ? y - 0.5 : g), z, k, indoor, life, fire, age: 0, heat: 1, d, f: 1, rate: 0, aS: Math.random(), aF: 0, aE: 0 });
  }

  update(dt, camera) {
    const fx = this.fx, S = fx.smoke, G = fx.glow, W = fx.wind, c = camera.position, dens = this.density, w = this.world;
    this.pall = Math.min(60, this.pall + dt * 20);
    this.haze *= Math.exp(-dt / 55);
    this.busy *= Math.exp(-dt / 3);
    if (fx.env) fx.env.haze = dens > 0 ? this.haze : 0;
    if (dens <= 0) { this.sites.length = 0; return; }
    // the budget: the bursts themselves come first when the pool runs full, and smoke that already fills the view gets no more
    // added to it (big translucent quads are what costs frame rate, and a wall of smoke is no fun to fight in either)
    this.fillT -= dt; if (this.fillT <= 0) { this.fillT = 0.3; this._fill(camera); }
    const room = (S.n < S.max * 0.72 ? 1 : S.n < S.max * 0.9 ? 0.35 : 0) * Math.max(0, Math.min(1, (FILL_MAX - this.fill) / 2.5));
    // ---- smouldering sites
    let want = 0;
    for (const s of this.sites) {
      s.age += dt; s.d = Math.hypot(s.x - c.x, s.z - c.z); s.f = 1 - s.age / s.life;
      s.heat = Math.max(1, s.heat - dt * 0.06);
      s.rate = s.f > 0 && s.d < 330 ? ((s.indoor ? 1.6 : 1.9) * Math.pow(s.k, 0.8) * (0.3 + 0.7 * s.f) * Math.min(1.5, s.heat)) / Math.min(2.2, 1 + s.d / 110) : 0;
      want += s.rate;
    }
    const scale = Math.min(1, (SMOKE_BUDGET * dens) / (want + 1e-3)) * dens * room;
    for (let i = this.sites.length - 1; i >= 0; i--) {
      const s = this.sites[i];
      if (s.f <= 0) { this.sites.splice(i, 1); continue; }
      const burn = s.fire > 0 ? Math.max(0, 1 - s.age / s.fire) : 0, k = s.k, far = Math.min(2.2, 1 + s.d / 110);      // far plumes: fewer, larger puffs
      for (s.aS += s.rate * scale * dt; s.aS >= 1; s.aS--) {
        if (s.indoor) { S.emit(s.x + rr(-0.8, 0.8), s.y + rr(0.3, 1.1), s.z + rr(-0.8, 0.8), rr(-0.3, 0.3), rr(0.12, 0.45), rr(-0.3, 0.3), rr(3.5, 6), 0.7, rr(1.8, 2.8), 0.3, 0.29, 0.28, 0.14 + 0.2 * s.f, puff(), -0.02, 0.6, 0.6); continue; }
        // a column that climbs well clear of the roofs and leans away down the wind, to be seen from across the map:
        // black while the place is fresh, greyer and thinner as it cools; each puff swells and pales as it rises
        const tone = 0.1 + 0.16 * (1 - s.f), sz = rr(5.5, 8.5) * Math.pow(k, 0.6) * far, up = (0.5 + 0.42 * k) * (0.6 + 0.4 * s.f);
        const j = S.emit(s.x + rr(-0.9, 0.9) * k, s.y + rr(0.3, 1), s.z + rr(-0.9, 0.9) * k, rr(-0.3, 0.3), rr(1.8, 3) * up, rr(-0.3, 0.3), rr(9, 13) * (0.45 + 0.42 * k), sz * 0.2, sz, tone, tone * 0.97, tone * 0.93, 0.5 + 0.3 * s.f, puff(), -0.1, 0.06, 0.5);
        S.wind[j] = 0.35; S.hold[j] = 0.3; S.pale[j] = 1.1;
        if (burn > 0) { S.heat[j] = rr(0, 0.3) * burn; S.cool[j] = 2.6; }
      }
      if (burn <= 0 || s.d > 160) continue;
      // what is still burning: low flames, a fleck of ember now and then, firelight on the smoke above
      const near = s.d < 70;
      for (s.aF += (near ? 16 : 5) * burn * dens * dt; s.aF >= 1; s.aF--) {      // tongues of flame: small, quick, shrinking as they rise
        const j = G.emit(s.x + rr(-0.8, 0.8) * k * 0.6, s.y + 0.1, s.z + rr(-0.8, 0.8) * k * 0.6, rr(-0.2, 0.2), rr(1.2, 2.6), rr(-0.2, 0.2), rr(0.25, 0.5), rr(0.4, 0.75) * k * 0.55, 0.1, 3.4, 1.7, 0.4, 0.85 * Math.min(1, burn * 2), 0, 0, 0.5, 0.05);
        G.wind[j] = 0.5;
      }
      if (near) for (s.aE += 1.6 * burn * dens * dt; s.aE >= 1; s.aE--) fx.ember(s.x + rr(-0.8, 0.8), s.y + 0.3, s.z + rr(-0.8, 0.8));
      fx.fireLight(s.x, s.y + 0.7, s.z, 0.75 * Math.min(1, burn * 2) * (k / 1.9));
    }
    // ---- battle haze: wide, thin banks that start upwind of the camera and drift through the view
    const A = this.acc, lvl = 0.12 + 0.88 * this.haze;
    for (A.bank += 0.8 * lvl * dens * room * dt; A.bank >= 1; A.bank--) {
      const a = W.a + Math.PI + rr(-1.3, 1.3), r = rr(24, 78), x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, g = w.surfaceAt(x, z);
      if (Math.abs(g - c.y) > 14) continue;
      const sz = rr(15, 24), j = S.emit(x, g + rr(1.5, 4.5), z, W.x * 0.6, rr(0.02, 0.1), W.z * 0.6, rr(15, 24), sz * 0.65, sz * 1.4, 0.4, 0.385, 0.365, rr(0.1, 0.16) * (0.7 + 0.9 * this.haze), Math.random() < 0.7 ? WISP : puff(), 0, 0.05, 4.5);
      S.wind[j] = 1; S.hold[j] = 0.35;
    }
    // ---- ash sifting down (not under a roof)
    this.roofT -= dt;
    if (this.roofT <= 0) { this.roofT = 0.5; this.roofed = w.ceilingAt(c.x, c.z, c.y) < c.y + 30 || c.y < w.surfaceAt(c.x, c.z) - 1; }
    if (this.haze > 0.06 && !this.roofed) {
      for (A.ash += 46 * Math.min(1, this.haze * 1.6) * dens * dt; A.ash >= 1; A.ash--) {
        const tone = rr(0.05, 0.16), sz = rr(0.012, 0.028), a = Math.random() * 6.283, r = rr(2.5, 10);      // (not right in front of the eye)
        const j = S.emit(c.x + Math.cos(a) * r, c.y + rr(-1, 5), c.z + Math.sin(a) * r, W.x * 0.6 + rr(-0.3, 0.3), rr(-0.95, -0.35), W.z * 0.6 + rr(-0.3, 0.3), rr(3, 5.5), sz, sz, tone, tone, tone, 0.85, 0, 0, 0, 0.5);
        S.wind[j] = 0.5;
      }
    }
    // ---- the wrecks that have burnt out still give off a thread of smoke
    for (A.wreck += dt * 2.2 * dens; A.wreck >= 1; A.wreck--) {
      const o = this.cold[(Math.random() * this.cold.length) | 0];
      if (!o || Math.hypot(o.x - c.x, o.z - c.z) > 130 || !room) continue;
      const j = S.emit(o.x + rr(-0.7, 0.7), o.y + (o.type === 'tank' ? 2.2 : 1.8), o.z + rr(-0.7, 0.7), 0, rr(0.5, 1.1), 0, rr(5, 8), 0.5, rr(2.2, 3.6), 0.3, 0.3, 0.3, 0.17, Math.random() < 0.5 ? WISP : puff(), -0.03, 0.15, 1);
      S.wind[j] = 0.9; S.hold[j] = 0.2;
    }
  }

  /** screens' worth of smoke quads in front of the camera (their area on screen, summed): this.fill as they are now, this.fillSoon with the young ones at the size they will grow to */
  _fill(camera) {
    const S = this.fx.smoke, e = camera.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], th = Math.tan((camera.fov * Math.PI) / 360), asp = camera.aspect, p = S.p;
    let now = 0, soon = 0;
    for (let i = 0; i < S.n; i++) {
      const s1 = S.s1[i];
      if (s1 < 1) continue;                                                        // (too small to matter)
      const dx = p[i * 3] - e[12], dy = p[i * 3 + 1] - e[13], dz = p[i * 3 + 2] - e[14], d = dx * fx + dy * fy + dz * fz;
      if (d < 0.3) continue;
      const t = S.age[i] / S.life[i], sz = S.s0[i] + (s1 - S.s0[i]) * (1 - (1 - t) * (1 - t));
      if (Math.hypot(dx - fx * d, dy - fy * d, dz - fz * d) - s1 * 0.5 > d * th * asp) continue;
      const k = 0.55 / asp / (4 * d * d * th * th);
      if (d > Math.min(sz * 0.8, 9) * 0.45) now += Math.min(1, sz * sz * k);        // (nearer than that it is not drawn: see the vertex shader in fx.js)
      const sf = t < 0.6 ? s1 : sz;
      if (d > Math.min(sf * 0.8, 9) * 0.45) soon += Math.min(1, sf * sf * k);
    }
    this.fill = now; this.fillSoon = soon;
  }
}
