// Bakes every sound of client/js/sfx/bank.js to a .wav file, to listen to and measure them outside the game.
//   node tools/sfx/render.mjs [out dir] [name ...]
import fs from 'node:fs';
import path from 'node:path';
import { SR } from '../../client/js/sfx/dsp.js';
import { SOUNDS, LOOPS, VARIANTS, bake } from '../../client/js/sfx/bank.js';

const out = process.argv[2] || 'sfx-preview', only = process.argv.slice(3);
fs.mkdirSync(out, { recursive: true });
export function wav(x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  return b;
}
let total = 0, ms = 0;
for (const name of [...SOUNDS, ...LOOPS]) {
  if (only.length && !only.includes(name)) continue;
  for (let v = 0; v < (VARIANTS[name] || 1); v++) {
    const t0 = performance.now(), x = bake(name, v), dt = performance.now() - t0;
    let pk = 0, sq = 0, bad = 0; for (const s of x) { const a = Math.abs(s); if (a > pk) pk = a; sq += s * s; if (!Number.isFinite(s)) bad++; }
    fs.writeFileSync(path.join(out, `${name}${(VARIANTS[name] || 1) > 1 ? '_' + v : ''}.wav`), wav(x));
    total += x.length; ms += dt;
    console.log(`${name.padEnd(20)} ${v}  ${(x.length / SR).toFixed(2)} s  peak ${pk.toFixed(2)}  rms ${(10 * Math.log10(sq / x.length + 1e-12)).toFixed(0)} dB  ${dt.toFixed(0)} ms${bad ? '  NaN!' : ''}`);
  }
}
console.log(`${(total / SR).toFixed(1)} s of sound baked in ${ms.toFixed(0)} ms`);
