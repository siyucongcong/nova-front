// Smoke sprites for the particle system (gfx/fx.js): a 2x2 atlas of billowing puffs, made at start-up.
// Unlike the plain soft blob in T.particles these carry shape: each texel holds
//   R, G  the slope of the puff's surface (0.5 = flat) — the shader lights the smoke with it, so a cloud has a sunny side,
//         a shaded side and creases between its lobes instead of being one flat tone
//   B     how deep in a crease the texel lies (1 = open, lower = shaded by the lobes around it)
//   A     density
// Cells 0-2 are dense billows built from overlapping round lobes (explosions, fires, dust); cell 3 is thin and
// stringy (drifting haze). Pure data, no three.js: tools can run it under Node to look at the result.
import { fbm, smoothstep, mulberry32 } from '/shared/util.js';

export const PUFF_CELLS = 4;
/** sprite frame numbers of these cells in the particle system: PUFF, PUFF + 1, PUFF + 2 = billows, WISP = thin haze */
export const PUFF = 4, WISP = 7;
const SM = 22;

export function puffAtlasData(S = 256) {
  const W = S * 2, data = new Uint8Array(W * W * 4), den = new Float32Array(S * S), hgt = new Float32Array(S * S), cav = new Float32Array(S * S);
  for (let c = 0; c < PUFF_CELLS; c++) {
    const seed = 911 + c * 53, wisp = c === 3, ox = (c & 1) * S, oy = (c >> 1) * S, rnd = mulberry32(seed);
    // lobes: big ones near the middle, smaller ones crowding the rim, all inside the cell
    const lobes = [];
    for (let n = 0; n < 54; n++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 0.68, r = Math.min(0.92 - d, (n < 6 ? 0.3 : 0.13) + rnd() * 0.15);
      if (r > 0.08) lobes.push([Math.cos(a) * d, Math.sin(a) * d, r]);
    }
    for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
      const u = ((x + 0.5) / S) * 2 - 1, v = ((y + 0.5) / S) * 2 - 1, r = Math.hypot(u, v);
      if (r >= 0.985) { den[i] = hgt[i] = 0; cav[i] = 1; continue; }
      const n1 = fbm(u * 2.6 + 3.1, v * 2.6 + 1.3, 4, seed), n2 = fbm(u * 2.6 + 7.7, v * 2.6 + 9.2, 4, seed + 5);
      if (wisp) {
        // streaks: smooth noise pulled sideways by a second noise, densest in the middle
        const pu = u + (n1 - 0.5) * 1.5, pv = v + (n2 - 0.5) * 1.5, s = fbm(pu * 1.3 + 4.2, pv * 2.9 + 8.8, 4, seed + 9);
        const d = Math.pow(smoothstep(0.3, 0.95, s + (0.45 - r) * 0.55), 1.25) * (1 - smoothstep(0.5, 0.96, r));
        den[i] = d; hgt[i] = d * 0.5; cav[i] = 0.85 + 0.15 * smoothstep(0.4, 0.7, s);
        continue;
      }
      const pu = u + (n1 - 0.5) * 0.16, pv = v + (n2 - 0.5) * 0.16;      // a little wobble so the lobes are not perfect circles
      let h1 = 0, h2 = 0, keep = 1, sum = 0;
      for (const L of lobes) {
        const dx = pu - L[0], dy = pv - L[1], q = 1 - (dx * dx + dy * dy) / (L[2] * L[2]);
        if (q <= 0) continue;
        const h = Math.sqrt(q) * L[2];
        if (h > h1) { h2 = h1; h1 = h; } else if (h > h2) h2 = h;
        sum += Math.exp(SM * h);                                  // smooth maximum: lobes melt into each other, no hard seams
        keep *= 1 - smoothstep(0, 0.9, q) * 0.7;
      }
      let d = 1 - keep;
      d *= smoothstep(0.0, 0.6, d + (n1 - 0.47) * 1.2);          // frayed rim
      d *= 1 - smoothstep(0.25, 0.97, r) * 0.78;                  // thinner toward the outside: overlapping puffs melt into one cloud,
      d *= 1 - smoothstep(0.8, 0.975, r);                         // and nothing reaches the cell border (the atlas is mip-mapped)
      den[i] = Math.min(1, d * 1.3);
      hgt[i] = (sum > 0 ? Math.log(sum) / SM : 0) + (n2 - 0.5) * 0.04;
      cav[i] = 0.7 + 0.3 * smoothstep(0, 0.16, h1 - h2);         // the seam between two lobes lies in shade
    }
    const K = wisp ? 0 : (S / 256) * 22;        // (haze is too thin to have a surface)
    for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
      const xl = x > 0 ? i - 1 : i, xr = x < S - 1 ? i + 1 : i, yd = y > 0 ? i - S : i, yu = y < S - 1 ? i + S : i;
      const gx = Math.max(-1, Math.min(1, (hgt[xl] - hgt[xr]) * K)), gy = Math.max(-1, Math.min(1, (hgt[yd] - hgt[yu]) * K));
      const o = ((oy + y) * W + ox + x) * 4;
      data[o] = 127.5 + 127.5 * gx; data[o + 1] = 127.5 + 127.5 * gy; data[o + 2] = 255 * cav[i]; data[o + 3] = 255 * den[i];
    }
  }
  return { data, size: W };
}
