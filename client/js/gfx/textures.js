// Procedural PBR textures (albedo + normal) and sprite/alpha textures. Nothing is downloaded.
import * as THREE from 'three';
import { tfbm, tnoise, hash2, clamp, smoothstep } from '/shared/util.js';
import { puffAtlasData } from './puffs.js';

let ANISO = 8;
export function setAnisotropy(a) { ANISO = a; }

// fn(u, v, out) writes out[0..2] = sRGB colour (0..1), out[3] = height (0..1)
function pbr(size, fn, strength = 2.5) {
  const col = new Uint8Array(size * size * 4), hgt = new Float32Array(size * size), o = [0, 0, 0, 0];
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    fn(x / size, y / size, o);
    col[i * 4] = clamp(o[0], 0, 1) * 255; col[i * 4 + 1] = clamp(o[1], 0, 1) * 255; col[i * 4 + 2] = clamp(o[2], 0, 1) * 255; col[i * 4 + 3] = 255;
    hgt[i] = o[3];
  }
  const nrm = new Uint8Array(size * size * 4), m = size - 1;
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const dx = (hgt[y * size + ((x + 1) & m)] - hgt[y * size + ((x - 1) & m)]) * strength * (size / 256);
    const dy = (hgt[((y + 1) & m) * size + x] - hgt[((y - 1) & m) * size + x]) * strength * (size / 256);
    const l = Math.hypot(dx, dy, 1);
    nrm[i * 4] = (-dx / l * 0.5 + 0.5) * 255; nrm[i * 4 + 1] = (-dy / l * 0.5 + 0.5) * 255; nrm[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255; nrm[i * 4 + 3] = 255;
  }
  const mk = (data, srgb) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = ANISO; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
    return t;
  };
  return { map: mk(col, true), normalMap: mk(nrm, false) };
}

function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ANISO;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function buildTextures() {
  const T = {};
  // ---- terrain
  T.grass = pbr(512, (u, v, o) => {
    const a = tfbm(u * 6, v * 6, 6, 5, 11), b = tfbm(u * 48, v * 48, 48, 3, 12), blades = tnoise(u * 180, v * 60, 180, 13) * tnoise(u * 70, v * 200, 70, 14);
    const k = 0.62 + a * 0.5 + (b - 0.5) * 0.35 + (blades - 0.25) * 0.5;
    o[0] = 0.23 * k + (b > 0.7 ? 0.05 : 0); o[1] = 0.31 * k; o[2] = 0.105 * k; o[3] = b * 0.5 + blades * 0.9;
  }, 3);
  T.dirt = pbr(512, (u, v, o) => {
    const a = tfbm(u * 5, v * 5, 5, 5, 21), b = tfbm(u * 40, v * 40, 40, 4, 22), peb = tnoise(u * 110, v * 110, 110, 23);
    const stones = smoothstep(0.84, 0.95, peb), k = 0.7 + a * 0.42 + (b - 0.5) * 0.26;
    o[0] = 0.31 * k + stones * 0.07; o[1] = 0.245 * k + stones * 0.065; o[2] = 0.175 * k + stones * 0.06; o[3] = a * 0.6 + b * 0.4 + stones * 0.5;
  }, 2.2);
  T.rock = pbr(512, (u, v, o) => {
    const a = tfbm(u * 4, v * 4, 4, 6, 31), ridged = 1 - Math.abs(tfbm(u * 9, v * 9, 9, 4, 32) * 2 - 1), fine = tfbm(u * 64, v * 64, 64, 3, 33);
    const crack = smoothstep(0.9, 0.99, ridged), k = 0.5 + a * 0.55 + (fine - 0.5) * 0.3 - crack * 0.3;
    o[0] = 0.47 * k; o[1] = 0.45 * k; o[2] = 0.41 * k; o[3] = a * 0.8 + fine * 0.3 - crack * 0.8;
  }, 4);
  T.noise = pbr(256, (u, v, o) => { const a = tfbm(u * 4, v * 4, 4, 5, 41); o[0] = o[1] = o[2] = a; o[3] = a; }, 1).map;
  T.noise.colorSpace = THREE.NoColorSpace; T.noise.needsUpdate = true;

  // ---- building materials
  const planks = (seed, base, vary) => pbr(512, (u, v, o) => {
    const boards = 8, bi = Math.floor(v * boards), fv = v * boards - bi;
    const off = hash2(bi, 7, seed) * 3, tint = 0.72 + hash2(bi, 3, seed) * vary;
    const grain = tfbm(u * 5 + off, v * 90, 5, 4, seed + bi * 3) * 0.6 + tnoise(u * 3 + off, v * 260, 3, seed + 5) * 0.4;
    const gap = Math.min(smoothstep(0, 0.045, fv), smoothstep(0, 0.045, 1 - fv));
    const seamU = (u * 2.0 + off * 0.37) % 1, seam = smoothstep(0, 0.012, Math.abs(seamU - 0.5));
    const k = tint * (0.7 + grain * 0.5) * (0.35 + 0.65 * gap) * (0.6 + 0.4 * seam);
    const nail = Math.hypot(((u * 2 + off * 0.37 + 0.56) % 1) - 0.5, (fv - 0.5) * 0.25) < 0.012 ? 0.5 : 1;
    o[0] = base[0] * k * nail; o[1] = base[1] * k * nail; o[2] = base[2] * k * nail; o[3] = grain * 0.35 + gap * 0.8 * seam;
  }, 3);
  T.planks = planks(51, [0.58, 0.47, 0.34], 0.4);
  T.planksDark = planks(57, [0.36, 0.2, 0.15], 0.45);
  T.planksPale = planks(59, [0.9, 0.88, 0.84], 0.22);       // painted boards: doors and shutters tint this per instance
  T.shingle = pbr(256, (u, v, o) => {
    const rows = 8, ri = Math.floor(v * rows), fv = v * rows - ri, uu = u * 10 + (ri & 1) * 0.5, ci = Math.floor(uu), fu = uu - ci;
    const tint = 0.6 + hash2(ci % 10, ri, 61) * 0.5, edge = Math.min(smoothstep(0, 0.07, fu), smoothstep(0, 0.07, 1 - fu)) * smoothstep(0, 0.14, fv);
    const n = tfbm(u * 30, v * 30, 30, 3, 62), k = tint * (0.4 + 0.6 * edge) * (0.8 + n * 0.4);
    o[0] = 0.3 * k; o[1] = 0.25 * k; o[2] = 0.21 * k; o[3] = edge * 0.7 + (1 - fv) * 0.5 + n * 0.2;
  }, 3.5);
  T.stone = pbr(512, (u, v, o) => {
    const rows = 7, ri = Math.floor(v * rows), fv = v * rows - ri, uu = u * 4 + hash2(ri, 1, 71) * 3, ci = Math.floor(uu), fu = uu - ci;
    const mortar = Math.min(smoothstep(0, 0.06, fu), smoothstep(0, 0.06, 1 - fu)) * Math.min(smoothstep(0, 0.1, fv), smoothstep(0, 0.1, 1 - fv));
    const tint = 0.62 + hash2(ci % 4, ri, 72) * 0.42, n = tfbm(u * 24, v * 24, 24, 4, 73), k = tint * (0.75 + n * 0.5) * (0.45 + 0.55 * mortar);
    o[0] = 0.52 * k; o[1] = 0.49 * k; o[2] = 0.44 * k; o[3] = mortar * 0.8 + n * 0.35;
  }, 3.5);
  // ---- village walls and roofs
  const mix = (a, b, t) => a + (b - a) * t;
  T.brick = pbr(512, (u, v, o) => {          // running bond, 18 courses of 6 bricks per tile (1.35 m), mortar joints, the odd over-fired brick
    const rows = 18, cols = 6, ri = Math.floor(v * rows), fv = v * rows - ri, uu = u * cols + (ri & 1) * 0.5, ci = Math.floor(uu), fu = uu - ci;
    const m = Math.min(smoothstep(0, 0.035, fu), smoothstep(0, 0.035, 1 - fu)) * Math.min(smoothstep(0, 0.1, fv), smoothstep(0, 0.1, 1 - fv));
    const h = hash2(((ci % cols) + cols) % cols, ri, 211), n = tfbm(u * 48, v * 48, 48, 3, 212), big = tfbm(u * 4, v * 4, 4, 3, 213);
    const k = (0.8 + n * 0.36) * (0.84 + big * 0.3), dark = h > 0.87 ? 0.62 : 1, mo = 0.6 * (0.86 + n * 0.28);
    o[0] = mix(mo, (0.58 + h * 0.16) * k * dark, m); o[1] = mix(mo * 0.97, (0.29 + h * 0.07) * k * dark, m); o[2] = mix(mo * 0.9, (0.21 + h * 0.05) * k * dark, m);
    o[3] = m * (0.72 + n * 0.28);
  }, 3.2);
  // ---- the Bund: dressed stone, pale brick (tinted grey for lilong walls), asphalt, paving flags
  T.ashlar = pbr(512, (u, v, o) => {         // coursed ashlar: 6 courses per tile, staggered joints, each block its own tone, a tooled face
    const rows = 6, ri = Math.floor(v * rows), fv = v * rows - ri, uu = u * 3 + (ri & 1) * 0.5 + hash2(ri, 3, 301) * 0.2, ci = Math.floor(uu), fu = uu - ci;
    const j = Math.min(smoothstep(0, 0.022, fu), smoothstep(0, 0.022, 1 - fu)) * Math.min(smoothstep(0, 0.05, fv), smoothstep(0, 0.05, 1 - fv));
    const tone = 0.86 + hash2(((ci % 3) + 3) % 3, ri, 302) * 0.14, n = tfbm(u * 40, v * 40, 40, 3, 303), big = tfbm(u * 3, v * 3, 3, 3, 304), k = tone * (0.86 + n * 0.14) * (0.9 + big * 0.14) * (0.62 + 0.38 * j);
    o[0] = k; o[1] = k * 0.985; o[2] = k * 0.955; o[3] = j * 0.75 + n * 0.25;
  }, 2.6);
  T.brickPale = pbr(512, (u, v, o) => {
    const rows = 18, cols = 6, ri = Math.floor(v * rows), fv = v * rows - ri, uu = u * cols + (ri & 1) * 0.5, ci = Math.floor(uu), fu = uu - ci;
    const m = Math.min(smoothstep(0, 0.035, fu), smoothstep(0, 0.035, 1 - fu)) * Math.min(smoothstep(0, 0.1, fv), smoothstep(0, 0.1, 1 - fv));
    const h = hash2(((ci % cols) + cols) % cols, ri, 311), n = tfbm(u * 48, v * 48, 48, 3, 312), big = tfbm(u * 4, v * 4, 4, 3, 313), k = (0.74 + h * 0.2) * (0.84 + n * 0.3) * (0.86 + big * 0.26);
    o[0] = mix(0.9, k, m); o[1] = mix(0.9, k, m); o[2] = mix(0.88, k * 1.02, m); o[3] = m * (0.72 + n * 0.28);
  }, 3.0);
  T.asphalt = pbr(512, (u, v, o) => {        // tarmacadam: fine aggregate, darker patches of repair, worn lighter in bands
    const fine = tfbm(u * 90, v * 90, 90, 2, 321), mid = tfbm(u * 14, v * 14, 14, 3, 322), big = tfbm(u * 3, v * 3, 3, 4, 323), patch = smoothstep(0.56, 0.6, tfbm(u * 5 + 3, v * 5, 5, 3, 324));
    const k = (0.12 + fine * 0.05 + mid * 0.035 + big * 0.05) * (1 - patch * 0.2);
    o[0] = k; o[1] = k; o[2] = k * 1.02; o[3] = fine * 0.5 + mid * 0.3;
  }, 1.6);
  T.flags = pbr(512, (u, v, o) => {          // pavement flags, 4 x 4 per tile, a half-bond, worn edges
    const rows = 4, ri = Math.floor(v * rows), fv = v * rows - ri, uu = u * 4 + (ri & 1) * 0.5, ci = Math.floor(uu), fu = uu - ci;
    const j = Math.min(smoothstep(0, 0.02, fu), smoothstep(0, 0.02, 1 - fu)) * Math.min(smoothstep(0, 0.02, fv), smoothstep(0, 0.02, 1 - fv));
    const tone = 0.52 + hash2(((ci % 4) + 4) % 4, ri, 331) * 0.1, n = tfbm(u * 50, v * 50, 50, 3, 332), big = tfbm(u * 4, v * 4, 4, 3, 333), k = tone * (0.84 + n * 0.2) * (0.86 + big * 0.24) * (0.55 + 0.45 * j);
    o[0] = k; o[1] = k * 0.99; o[2] = k * 0.96; o[3] = j * 0.8 + n * 0.2;
  }, 2.2);
  T.plaster = pbr(512, (u, v, o) => {        // lime render: soft mottling, a fine grain, hairline cracks — no pits
    const big = tfbm(u * 3, v * 3, 3, 4, 221), mid = tfbm(u * 12, v * 12, 12, 3, 222), fine = tfbm(u * 72, v * 72, 72, 2, 223);
    const c1 = Math.abs(tfbm(u * 5, v * 5, 5, 3, 224) - 0.5), crack = 1 - smoothstep(0.0015, 0.007, c1) * 1.0;
    const c = (0.84 + big * 0.14 + mid * 0.07 + fine * 0.05) * (1 - crack * 0.3);
    o[0] = c; o[1] = c * 0.988; o[2] = c * 0.955; o[3] = mid * 0.35 + fine * 0.22 - crack * 0.7;
  }, 1.3);
  T.roofTile = pbr(512, (u, v, o) => {       // courses of clay pantiles, each a little different, shadow where the course above laps over
    const rows = 10, cols = 12, ri = Math.floor(v * rows), fv = v * rows - ri, uu = u * cols + (ri & 1) * 0.5, ci = Math.floor(uu), fu = uu - ci;
    const round = Math.sin(fu * Math.PI), lap = smoothstep(0, 0.2, fv) * (1 - smoothstep(0.93, 1, fv) * 0.5);
    const h = hash2(((ci % cols) + cols) % cols, ri, 231), n = tfbm(u * 40, v * 40, 40, 3, 232), moss = smoothstep(0.62, 0.8, tfbm(u * 6, v * 6, 6, 3, 233));
    const k = (0.74 + h * 0.34) * (0.82 + n * 0.3) * (0.5 + 0.5 * lap) * (0.72 + 0.28 * round);
    o[0] = mix(0.76, 0.36, moss * 0.5) * k; o[1] = mix(0.37, 0.4, moss * 0.5) * k; o[2] = mix(0.25, 0.22, moss * 0.5) * k; o[3] = round * 0.55 + fv * 0.45;
  }, 3.4);
  T.concrete = pbr(512, (u, v, o) => {
    const a = tfbm(u * 4, v * 4, 4, 5, 81), fine = tfbm(u * 70, v * 70, 70, 3, 82), streak = tfbm(u * 30, v * 2, 30, 3, 83);
    const form = smoothstep(0, 0.02, Math.abs(((v * 3) % 1) - 0.5)), pit = smoothstep(0.82, 0.9, tnoise(u * 90, v * 90, 90, 84));
    const k = (0.62 + a * 0.4 + (fine - 0.5) * 0.18 - (streak > 0.62 ? (streak - 0.62) * 0.9 : 0)) * (0.82 + 0.18 * form) - pit * 0.18;
    o[0] = 0.56 * k; o[1] = 0.55 * k; o[2] = 0.52 * k; o[3] = fine * 0.3 + form * 0.5 - pit * 0.8;
  }, 2.5);
  T.metal = pbr(256, (u, v, o) => {
    const ridge = Math.sin(u * Math.PI * 2 * 14) * 0.5 + 0.5, rust = tfbm(u * 6, v * 6, 6, 5, 91), fine = tfbm(u * 50, v * 50, 50, 3, 92);
    const r = smoothstep(0.6, 0.78, rust + (fine - 0.5) * 0.3) * 0.8, k = 0.62 + ridge * 0.28 + (fine - 0.5) * 0.12;
    o[0] = (0.37 * (1 - r) + 0.4 * r) * k; o[1] = (0.41 * (1 - r) + 0.3 * r) * k; o[2] = (0.36 * (1 - r) + 0.22 * r) * k; o[3] = ridge;
  }, 3);
  T.paint = pbr(256, (u, v, o) => {
    const a = tfbm(u * 5, v * 5, 5, 5, 101), s = tnoise(u * 200, v * 9, 200, 102), k = 0.75 + a * 0.4 - (s > 0.88 ? 0.2 : 0);
    o[0] = o[1] = o[2] = k; o[3] = a * 0.5 + (s > 0.88 ? -0.5 : 0);
  }, 2);
  T.fabric = pbr(256, (u, v, o) => {
    const w = (Math.sin(u * Math.PI * 2 * 60) * 0.5 + 0.5) * (Math.sin(v * Math.PI * 2 * 60) * 0.5 + 0.5), n = tfbm(u * 6, v * 6, 6, 4, 111), k = 0.72 + n * 0.4 + w * 0.12;
    o[0] = o[1] = o[2] = k; o[3] = w * 0.6 + n * 0.5;
  }, 2.5);
  T.burlap = pbr(256, (u, v, o) => {
    const w = (Math.sin(u * Math.PI * 2 * 40) * 0.5 + 0.5) + (Math.sin(v * Math.PI * 2 * 40) * 0.5 + 0.5), n = tfbm(u * 5, v * 5, 5, 4, 121), k = 0.6 + n * 0.45 + w * 0.1;
    o[0] = 0.6 * k; o[1] = 0.52 * k; o[2] = 0.37 * k; o[3] = w * 0.45 + n * 0.5;
  }, 3);
  T.bark = pbr(256, (u, v, o) => {
    const a = tfbm(u * 10, v * 2.5, 10, 5, 131), b = tnoise(u * 34, v * 6, 34, 132), k = 0.45 + a * 0.7 - (b > 0.72 ? 0.25 : 0);
    o[0] = 0.3 * k; o[1] = 0.24 * k; o[2] = 0.19 * k; o[3] = a * 0.9 - (b > 0.72 ? 0.6 : 0);
  }, 5);
  const camo = (seed, c1, c2, c3) => pbr(512, (u, v, o) => {
    const a = tfbm(u * 3, v * 3, 3, 4, seed), b = tfbm(u * 3 + 0.5, v * 3 + 0.5, 3, 4, seed + 9), fine = tfbm(u * 60, v * 60, 60, 3, seed + 3), dirt = tfbm(u * 5, v * 5, 5, 5, seed + 5);
    const c = a > 0.56 ? c2 : b > 0.57 ? c3 : c1, k = 0.82 + (fine - 0.5) * 0.3 - smoothstep(0.55, 0.8, dirt) * 0.25;
    o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k; o[3] = fine * 0.4;
  }, 1.5);
  T.camo0 = camo(141, [0.27, 0.33, 0.2], [0.17, 0.21, 0.14], [0.4, 0.38, 0.27]);
  T.camo1 = camo(151, [0.44, 0.39, 0.3], [0.29, 0.26, 0.21], [0.5, 0.46, 0.38]);
  T.track = pbr(128, (u, v, o) => {
    const fv = (u * 8) % 1, tread = smoothstep(0.1, 0.25, fv) * (1 - smoothstep(0.75, 0.9, fv)), k = 0.25 + tread * 0.35;
    o[0] = o[1] = o[2] = k * 0.5; o[3] = tread;
  }, 6);

  // ---- alpha cut-outs
  T.grassBlades = canvasTex(256, 128, (g, w, h) => {
    for (let i = 0; i < 46; i++) {
      const x = 8 + Math.random() * (w - 16), ht = h * (0.45 + Math.random() * 0.55), lean = (Math.random() - 0.5) * 34, bw = 3 + Math.random() * 4;
      const gr = g.createLinearGradient(0, h, 0, h - ht);
      const l = 26 + Math.random() * 14;
      gr.addColorStop(0, `hsl(${78 + Math.random() * 22},${38 + Math.random() * 16}%,${l * 0.55}%)`);
      gr.addColorStop(1, `hsl(${68 + Math.random() * 26},${40 + Math.random() * 18}%,${l + 12}%)`);
      g.fillStyle = gr; g.beginPath(); g.moveTo(x - bw, h); g.quadraticCurveTo(x + lean * 0.3, h - ht * 0.6, x + lean, h - ht); g.quadraticCurveTo(x + lean * 0.4 + bw * 0.5, h - ht * 0.5, x + bw, h); g.fill();
    }
  });
  T.needles = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#16301a'; g.fillRect(0, 0, w, h * 0.55);
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * w, y = Math.random() * h * 0.7, l = 18 + Math.random() * 40;
      g.strokeStyle = `hsl(${105 + Math.random() * 30},${30 + Math.random() * 20}%,${10 + Math.random() * 16}%)`; g.lineWidth = 1.5 + Math.random() * 2.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 16, y + l); g.stroke();
    }
    g.globalCompositeOperation = 'destination-out';
    for (let x = 0; x < w; x += 5) { const d = 12 + Math.random() * 60; g.fillRect(x, h - d, 2 + Math.random() * 4, d); }
    for (let i = 0; i < 60; i++) { g.beginPath(); g.arc(Math.random() * w, h * (0.55 + Math.random() * 0.45), 4 + Math.random() * 10, 0, 7); g.fill(); }
  }, true);
  T.leaves = canvasTex(256, 256, (g, w, h) => {
    for (let i = 0; i < 520; i++) {
      const a = Math.random() * 6.28, r = Math.pow(Math.random(), 0.6) * w * 0.47, x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a) * r, s = 7 + Math.random() * 9;
      g.fillStyle = `hsl(${82 + Math.random() * 34},${34 + Math.random() * 22}%,${12 + Math.random() * 20}%)`;
      g.save(); g.translate(x, y); g.rotate(Math.random() * 6.28); g.beginPath(); g.ellipse(0, 0, s, s * 0.45, 0, 0, 7); g.fill(); g.restore();
    }
  });
  // ---- sprite atlas (2x2): soft puff, flash, spark streak, shock ring
  T.particles = canvasTex(512, 512, (g) => {
    const puff = (cx, cy) => {
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * 6.28, r = Math.random() * 62, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, s = 36 + Math.random() * 52;
        const gr = g.createRadialGradient(x, y, 0, x, y, s); gr.addColorStop(0, 'rgba(255,255,255,0.17)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(x - s, y - s, s * 2, s * 2);
      }
    };
    puff(128, 128);
    let gr = g.createRadialGradient(384, 128, 0, 384, 128, 120); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(256, 0, 256, 256);
    g.save(); g.translate(384, 128); g.fillStyle = 'rgba(255,255,255,0.9)';
    for (let i = 0; i < 7; i++) { g.rotate(6.28 / 7 + Math.random() * 0.3); g.beginPath(); g.moveTo(0, -9); g.lineTo(70 + Math.random() * 46, 0); g.lineTo(0, 9); g.fill(); }
    g.restore();
    gr = g.createLinearGradient(20, 0, 236, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.75, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(128, 384, 108, 9, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 14; g.filter = 'blur(5px)'; g.beginPath(); g.arc(384, 384, 96, 0, 7); g.stroke(); g.filter = 'none';
  });
  // ---- billowing smoke puffs with surface slope and crease shading (see puffs.js): frames 4-7 of the particle system
  {
    const { data, size } = puffAtlasData(256), t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    T.puffs = t;
  }
  T.hole = canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30); gr.addColorStop(0, 'rgba(8,7,6,1)'); gr.addColorStop(0.28, 'rgba(14,12,10,0.95)'); gr.addColorStop(0.5, 'rgba(40,34,28,0.5)'); gr.addColorStop(1, 'rgba(40,34,28,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  T.scorch = canvasTex(128, 128, (g) => {
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * 6.28, r = Math.random() * 30, x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, s = 14 + Math.random() * 26;
      const gr = g.createRadialGradient(x, y, 0, x, y, s); gr.addColorStop(0, 'rgba(10,9,8,0.35)'); gr.addColorStop(1, 'rgba(10,9,8,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    }
  });
  T.dot = canvasTex(64, 64, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(32, 6); g.lineTo(58, 32); g.lineTo(32, 58); g.lineTo(6, 32); g.fill(); });
  T.reticle = canvasTex(128, 128, (g) => {
    g.strokeStyle = '#ff3a2a'; g.fillStyle = '#ff3a2a'; g.lineWidth = 3; g.beginPath(); g.arc(64, 64, 34, 0, 7); g.stroke();
    g.beginPath(); g.arc(64, 64, 4, 0, 7); g.fill();
    for (let i = 0; i < 4; i++) { g.save(); g.translate(64, 64); g.rotate(i * Math.PI / 2); g.fillRect(-1.5, -50, 3, 12); g.restore(); }
  });
  return T;
}
