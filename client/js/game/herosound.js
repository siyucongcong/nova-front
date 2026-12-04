// Sounds of the five heroes that joined the Vanguard. The guns are recordings and everything else is baked from the
// recipes in sfx/bank.js, all played through audio.js: a call with a position is heard from there (duller and later
// with distance, with the battlefield's reverb); without one it is the player's own (dry, centred).
export class HeroSound {
  constructor(audio) { this.a = audio; }

  // w: sniper pierce shotgun minigun smg pistol turret
  shot(w, own, x, y, z) { this.a.gun(w, own, x, y, z); }

  // ---- the player's own hands
  click(k = 1) { this.a.play('click', { gain: 0.3 * k }); }
  deny() { this.a.play('deny', { gain: 0.3, jitter: 0 }); }
  gasp() { this.a.play('gasp', { gain: 0.4 }); }
  bolt() { this.a.play('bolt', { gain: 0.45 }); }
  pump() { this.a.play('pump', { gain: 0.5 }); }
  shell() { this.a.play('shell', { gain: 0.4 }); }
  launch() { this.a.play('launch', { gain: 0.55 }); }
  arm() { this.a.play('arm', { gain: 0.45, jitter: 0 }); }
  lock(n) { for (let i = 0; i < Math.max(1, Math.min(8, n)); i++) this.a.play('locktick', { gain: 0.3, when: i * 0.06, rate: 1 + i * 0.025, jitter: 0 }); }
  throwBlade() { this.a.play('throwblade', { gain: 0.45 }); }
  beastStep() { this.a.play('beaststep', { gain: 0.5, jitter: 0.06 }); }
  silenced() { this.a.play('silenced', { gain: 0.45 }); }

  // ---- heard from where it happens (x undefined: the player's own)
  beacon(x, y, z) { this.a.at('beacon', x, y, z, 14, 160, 0.55); }
  grapple(x, y, z) { this.a.at('grapple', x, y, z, 8, 90, 0.6); }
  roar(x, y, z, beast) { this.a.at(beast ? 'roar_beast' : 'roar', x, y, z, 22, 260, 0.55); }
  pounce(x, y, z) { this.a.at('pounce', x, y, z, 10, 120, 0.7); }
  quake(x, y, z, big) { this.a.at(big ? 'quake_big' : 'quake', x, y, z, 30, 420, big ? 1.3 : 1); }
  transform(x, y, z, on) { this.a.at(on ? 'transform_on' : 'transform_off', x, y, z, 18, 200, 0.6); }
  claw(heavy, own, x, y, z) { this.a.at(heavy ? 'claw_heavy' : 'claw', own ? undefined : x, y, z, 7, 70, own ? 0.5 : 0.8); }
  clawHit(heavy, metal) { this.a.play('clawhit' + (heavy ? '_heavy' : '') + (metal ? '_metal' : ''), { gain: 0.7 }); }
  rocket(own, x, y, z) { this.a.at('rocket', own ? undefined : x, y, z, 26, 520, own ? 0.6 : 1.1, own ? { send: 0.15 } : {}); }
  missile(x, y, z) { this.a.at('missile', x, y, z, 22, 420, 0.8); }
  barrier(x, y, z, on) { this.a.at(on ? 'barrier_on' : 'barrier_off', x, y, z, 14, 160, 0.7); }
  barrierHit(x, y, z) { this.a.at('deflect', x, y, z, 8, 90, 0.45); }
  build(x, y, z) { this.a.at('build', x, y, z, 10, 110, 0.6); }
  emp(x, y, z) { this.a.at('emp', x, y, z, 32, 380, 0.95); }
  zap(x, y, z) { this.a.at('zap', x, y, z, 9, 80, 0.35); }
  repair(x, y, z) { this.a.at('repair', x, y, z, 9, 90, 0.6); }
  cloak(on, x, y, z) { this.a.at(on ? 'cloak_on' : 'cloak_off', x, y, z, 6, 45, x === undefined ? 0.5 : 0.35); }
  blink(x, y, z) { this.a.at('blink', x, y, z, 9, 100, 0.6); }
  markHit(x, y, z) { this.a.at('markhit', x, y, z, 9, 100, 0.55); }
  pop(x, y, z) { this.a.at('pop', x, y, z, 16, 240, 0.9); }
  buzz(x, y, z) { this.a.at('buzz', x, y, z, 7, 70, 0.4, { jitter: 0.01 }); }

  /** continuous sounds of the player's own: 'spin' (rotary gun, level 0..1 = how fast) and 'drone' (level 0 / 1, pitch) */
  loop(name, level, pitch = 1) {
    if (name === 'spin') this.a.run('spin', level > 0 ? 0.035 + level * 0.13 : 0, (0.4 + level * 0.8) * pitch, 0.05);
    else this.a.run('drone', level > 0 ? 0.11 * level : 0, pitch, 0.05);
  }
  stopAll() { this.loop('spin', 0); this.loop('drone', 0); }
}
