// Fronts of the far city (the blocks beyond the playable Bund), drawn at 1024 px instead of the 256 px grid of dark squares:
// coursed masonry or brick, string courses, window surrounds, sills, sashes with glazing bars, blinds, glass that reflects.
// One tile = 6 bays x 6 floors = 18 m square, the same layout as the simple version in city.js, so the UVs do not change.
import * as THREE from 'three';

const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const S = 1024, BAY = S / 6;
const canvas = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
const tex = (c, srgb, aniso) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; };

/** kind: 'stone' | 'cream' | 'grey' (coursed ashlar) or 'brick'. Returns { map, em, rough } textures */
export function hdFacade(wall, lit, kind, aniso = 8) {
  const r = rng(wall.length * 77 + kind.length * 131 + 5), cm = canvas(), g = cm.getContext('2d'), ce = canvas(), e = ce.getContext('2d'), cr = canvas(), q = cr.getContext('2d');
  const brick = kind === 'brick';
  g.fillStyle = wall; g.fillRect(0, 0, S, S); e.fillStyle = '#000'; e.fillRect(0, 0, S, S); q.fillStyle = 'rgb(0,236,0)'; q.fillRect(0, 0, S, S);
  // uneven tone: big soft patches, then the masonry
  for (let i = 0; i < 260; i++) { const w = 30 + r() * 150, h = 30 + r() * 150, x = r() * S, y = r() * S; g.fillStyle = r() < 0.5 ? `rgba(255,255,255,${0.012 + r() * 0.03})` : `rgba(0,0,0,${0.015 + r() * 0.04})`; for (const dx of [0, -S]) for (const dy of [0, -S]) g.fillRect(x + dx, y + dy, w, h); }
  if (brick) {
    const ch = S / 192, bw = S / 64;       // 9.4 cm courses, 28 cm bricks
    for (let j = 0; j < 192; j++) for (let i = 0; i < 64; i++) { const v = r(); if (v < 0.3) { g.fillStyle = v < 0.15 ? `rgba(0,0,0,${0.05 + r() * 0.1})` : `rgba(255,220,190,${0.04 + r() * 0.07})`; g.fillRect(i * bw + (j % 2) * bw * 0.5, j * ch, bw - 1, ch - 1); } }
    g.fillStyle = 'rgba(232,222,205,0.13)'; for (let j = 0; j < 192; j++) g.fillRect(0, j * ch + ch - 1, S, 1);
  } else {
    const ch = S / 45, bw = S / 20;        // 40 cm courses, 90 cm stones
    for (let j = 0; j < 45; j++) {
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, j * ch, S, 1.4); g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(0, j * ch + 1.4, S, 1.2);
      for (let i = 0; i < 20; i++) { const x = i * bw + (j % 2) * bw * 0.5 + 23; g.fillStyle = 'rgba(0,0,0,0.13)'; g.fillRect(x, j * ch, 1.3, ch); const v = r(); if (v < 0.35) { g.fillStyle = v < 0.18 ? `rgba(0,0,0,${0.02 + r() * 0.05})` : `rgba(255,255,255,${0.02 + r() * 0.045})`; g.fillRect(x + 1.3, j * ch + 1.4, bw - 1.3, ch - 1.4); } }
    }
  }
  const frame = brick ? '#d9d2bf' : kind === 'grey' ? '#2c3a33' : '#cfc8b4', blind = ['rgba(203,190,152,0.9)', 'rgba(180,170,140,0.9)', 'rgba(150,160,150,0.85)'];
  for (let j = 0; j < 6; j++) {
    const fy = j * BAY;
    // string course under each floor: lit top edge, shadow below, a little run-off
    g.fillStyle = 'rgba(255,255,255,0.17)'; g.fillRect(0, fy + 154, S, 6); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, fy + 160, S, 4);
    const sh = g.createLinearGradient(0, fy + 164, 0, fy + 182); sh.addColorStop(0, 'rgba(0,0,0,0.16)'); sh.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sh; g.fillRect(0, fy + 164, S, 18); if (j === 5) { g.fillStyle = sh; g.save(); g.translate(0, -S); g.fillRect(0, fy + 164, S, 18); g.restore(); }
    for (let i = 0; i < 6; i++) {
      const x = i * BAY + 48, y = fy + 36, w = 76, h = 104;
      // surround, head and sill
      g.fillStyle = brick ? 'rgba(226,216,196,0.5)' : 'rgba(255,255,255,0.15)'; g.fillRect(x - 9, y - 9, w + 18, h + 12);
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x - 10, y - 9, 1.3, h + 12); g.fillRect(x + w + 9, y - 9, 1.3, h + 12);
      g.fillStyle = brick ? 'rgba(232,224,206,0.85)' : 'rgba(255,255,255,0.24)'; g.fillRect(x - 14, y - 19, w + 28, 10); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x - 14, y - 9, w + 28, 3);
      // the opening: dark reveal, glass with a sky gradient
      g.fillStyle = '#0d1216'; g.fillRect(x, y, w, h);
      const gl = g.createLinearGradient(0, y, 0, y + h), k = 0.75 + r() * 0.5; gl.addColorStop(0, `rgb(${52 * k | 0},${68 * k | 0},${80 * k | 0})`); gl.addColorStop(0.55, `rgb(${24 * k | 0},${32 * k | 0},${39 * k | 0})`); gl.addColorStop(1, `rgb(${15 * k | 0},${20 * k | 0},${25 * k | 0})`);
      g.fillStyle = gl; g.fillRect(x + 4, y + 4, w - 8, h - 8); q.fillStyle = 'rgb(0,40,0)'; q.fillRect(x + 4, y + 4, w - 8, h - 8);
      const on = r() < lit, v = r();
      if (on) { e.fillStyle = r() < 0.3 ? '#ffe2a8' : '#f0b060'; e.fillRect(x + 4, y + 4, w - 8, h - 8); }
      if (v < 0.42) { const bh = (0.18 + r() * 0.5) * (h - 8); g.fillStyle = blind[(r() * 3) | 0]; g.fillRect(x + 4, y + 4, w - 8, bh); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 4, y + 4 + bh, w - 8, 2); q.fillStyle = 'rgb(0,225,0)'; q.fillRect(x + 4, y + 4, w - 8, bh); if (on) { e.fillStyle = 'rgba(255,226,170,0.55)'; e.fillRect(x + 4, y + 4, w - 8, bh); } }
      else if (v < 0.6) { g.fillStyle = 'rgba(196,188,170,0.8)'; g.fillRect(x + 4, y + 4, 13, h - 8); g.fillRect(x + w - 17, y + 4, 13, h - 8); q.fillStyle = 'rgb(0,225,0)'; q.fillRect(x + 4, y + 4, 13, h - 8); q.fillRect(x + w - 17, y + 4, 13, h - 8); }
      // shadow of the head on the glass, then the sash: frame, meeting rail, glazing bars
      const hs = g.createLinearGradient(0, y, 0, y + 20); hs.addColorStop(0, 'rgba(0,0,0,0.6)'); hs.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = hs; g.fillRect(x, y, w, 20);
      for (const c of [g, e, q]) {
        c.fillStyle = c === g ? frame : c === e ? '#000' : 'rgb(0,200,0)';
        c.fillRect(x + 2, y + 2, w - 4, 3.5); c.fillRect(x + 2, y + h - 5.5, w - 4, 3.5); c.fillRect(x + 2, y + 2, 3.5, h - 4); c.fillRect(x + w - 5.5, y + 2, 3.5, h - 4);
        c.fillRect(x + 2, y + h * 0.5 - 2, w - 4, 4.5); c.fillRect(x + w / 2 - 1.2, y + 2, 2.4, h - 4); c.fillRect(x + 2, y + h * 0.26, w - 4, 2); c.fillRect(x + 2, y + h * 0.76, w - 4, 2);
      }
      g.fillStyle = brick ? 'rgba(236,228,210,0.9)' : 'rgba(255,255,255,0.3)'; g.fillRect(x - 13, y + h, w + 26, 8); g.fillStyle = 'rgba(0,0,0,0.34)'; g.fillRect(x - 13, y + h + 8, w + 26, 4);
      for (const sx of [x - 12, x + w + 6]) { const st = g.createLinearGradient(0, y + h + 12, 0, y + h + 44); st.addColorStop(0, `rgba(0,0,0,${0.1 + r() * 0.12})`); st.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = st; g.fillRect(sx, y + h + 12, 6, 32); }
    }
  }
  // rain streaks down from the string courses
  for (let i = 0; i < 70; i++) { const x = r() * S, y = ((r() * 6) | 0) * BAY + 164, l = 30 + r() * 110, w = 2 + r() * 7, st = g.createLinearGradient(0, y, 0, y + l); st.addColorStop(0, `rgba(0,0,0,${0.05 + r() * 0.09})`); st.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = st; g.fillRect(x, y, w, l); }
  g.fillStyle = wall; g.fillRect(2, 2, 16, 16);          // the roofs sample this plain corner
  return { map: tex(cm, true, aniso), em: tex(ce, true, aniso), rough: tex(cr, false, aniso) };
}
