// Joinery and stonework for the openings the generator leaves bare. On the Bund the rooms one fights through have
// doorways and windows cut straight through the wall (world.openings, those not given a plank door or a shutter): a
// square hole in dressed granite reads as a piece of wall gone missing. Each one gets what a real opening has:
//   street face   a moulded stone architrave, a frieze and cornice over it, a sill on two brackets (windows) or a threshold
//   in the reveal a bronze (timber in brick walls) frame, and above head height a transom with a glazed light over it
//   windows       the two casements thrown open and folded flat against the wall outside
//   room face     a plain casing and a window board
// The way through stays as clear as the generator made it: nothing here collides, and nothing hangs lower than a man
// can stand under. Light enough (boxes only) to be drawn on every quality setting.
// In the village the same is done, in timber, for the plain doorways of the houses (1.1 m wide in a thin wall).
import * as THREE from 'three';
import { Kit } from './build.js';
import { boxUV } from './facades.js';

const L = 0.015;                      // how far a frame laps over the edge of the hole: no face of it lies in the plane of the reveal

/** one opening, local space: x along the wall, y up from the foot of the hole, z through the wall; the street is on +z */
function dress(kit, W, H, t, street, door, S, MT) {
  const hw = W / 2, f = t / 2, y0 = door ? 0 : -0.16, hj = H - L - y0, yj = y0 + hj / 2;
  const casing = (z) => {             // room side: flat casing, window board
    for (const s of [-1, 1]) kit.box(S, 0.135, H - L, 0.05, s * (hw + 0.0525), (H - L) / 2, z * (f + 0.01));
    kit.box(S, W + 0.24, 0.135, 0.05, 0, H + 0.0525, z * (f + 0.01));
    if (!door) kit.box(S, W + 0.3, 0.05, 0.13, 0, -0.01, z * (f + 0.035));
  };
  if (street) {
    // architrave: a flat band with a bead on its inner edge, mitred round the head
    for (const s of [-1, 1]) { kit.box(S, 0.215, hj, 0.09, s * (hw + 0.0925), yj, f + 0.015); kit.box(S, 0.07, hj, 0.04, s * (hw + 0.02), yj, f + 0.08); }
    kit.box(S, W + 0.4, 0.2 + L, 0.09, 0, H + 0.1 - L / 2, f + 0.015); kit.box(S, W + 0.11, 0.07, 0.04, 0, H + 0.02, f + 0.08);
    if (W < 3) {                      // frieze and cornice (the wide entrances carry a name board there instead)
      kit.box(S, W + 0.36, 0.13, 0.06, 0, H + 0.265, f);
      kit.box(S, W + 0.5, 0.05, 0.13, 0, H + 0.355, f + 0.035); kit.box(S, W + 0.64, 0.08, 0.2, 0, H + 0.42, f + 0.07); kit.box(S, W + 0.56, 0.03, 0.15, 0, H + 0.475, f + 0.045);
    }
    if (!door) {                      // sill: a weathered slab on two brackets
      kit.box(S, W + 0.52, 0.12, 0.25, 0, -0.045, f + 0.095);
      for (const s of [-1, 1]) { kit.box(S, 0.13, 0.17, 0.12, s * (hw + 0.09), -0.19, f + 0.06); kit.box(S, 0.13, 0.07, 0.07, s * (hw + 0.09), -0.31, f + 0.035); }
    }
    casing(-1);
  } else { casing(1); casing(-1); }
  if (door) kit.box(S, W + 0.3, 0.065, t + 0.22, 0, -0.0175, 0);                // threshold, right through the wall, standing 1.5 cm proud of the floor
  if (!street) return;
  // frame in the reveal, set towards the street face
  const zf = f - 0.17, clear = door ? 2.3 : 1.95, light = H - clear >= 0.45, top = light ? clear : H - 0.06;
  for (const s of [-1, 1]) kit.box(MT, 0.06, H - L, 0.07, s * (hw - 0.03), (H + L) / 2, zf);
  kit.box(MT, W - 0.12, 0.06, 0.07, 0, H - 0.03, zf);
  if (!door) kit.box(MT, W - 0.12, 0.05, 0.07, 0, 0.04, zf);
  if (light) {
    const h = H - 0.06 - (clear + 0.07), yc = clear + 0.07 + h / 2, n = Math.max(2, Math.round(W / 0.62));
    kit.box(MT, W - 0.12, 0.07, 0.09, 0, clear + 0.035, zf);
    kit.box('winDark', W - 0.12, h, 0.012, 0, yc, zf);
    for (let i = 1; i < n; i++) kit.box(MT, 0.032, h, 0.05, -hw + 0.06 + ((W - 0.12) * i) / n, yc, zf);
    if (h > 0.95) kit.box(MT, W - 0.12, 0.032, 0.05, 0, yc, zf);
  }
  if (door) return;
  // the casements, open: each leaf lies back flat on the wall beside the opening, in front of the architrave
  const lw = hw - 0.012, lh = top - 0.065 - 0.012, ly = 0.065 + lh / 2, z = f + 0.135, rows = Math.max(2, Math.round(lh / 0.5));
  for (const s of [-1, 1]) {
    const cx = s * (hw + 0.004 + lw / 2);
    for (const e of [-1, 1]) { kit.box(MT, 0.05, lh, 0.04, cx + e * (lw / 2 - 0.025), ly, z); kit.box(MT, lw - 0.1, 0.05, 0.04, cx, ly + e * (lh / 2 - 0.025), z); }
    kit.box('winDark', lw - 0.1, lh - 0.1, 0.01, cx, ly, z);
    for (let r = 1; r < rows; r++) kit.box(MT, lw - 0.1, 0.024, 0.03, cx, ly - lh / 2 + 0.05 + ((lh - 0.1) * r) / rows, z);
    if (lw > 0.5) kit.box(MT, 0.024, lh - 0.1, 0.03, cx, ly, z);
    for (const hy of [0.18, 0.82]) kit.box(MT, 0.05, 0.09, 0.03, s * (hw + 0.004), ly - lh / 2 + lh * hy, z - 0.03);      // hinges
  }
}

/** → { geo: { material: [geometry] }, count } for the bare openings, or null */
export function hdOpenings(world, texSize) {
  if (!world.openings) return null;
  const village = !world.bund;                               // in the village only the plain doorways inside the houses get a casing: the church's stone arches stay as built
  const kit = new Kit(), hit = (x, z) => world.buildings.find((b) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2);
  let count = 0;
  for (const o of world.openings) {
    if (!o.bare) continue;
    const nx = Math.sin(o.yaw), nz = Math.cos(o.yaw), r = o.t / 2 + 0.4, A = hit(o.x + nx * r, o.z + nz * r), B = hit(o.x - nx * r, o.z - nz * r), b = A || B, W = o.w, H = o.y1 - o.y0;
    if (village && !(o.t < 0.25 && Math.abs(W - 1.1) < 0.02)) continue;
    if (!b || (b.kind === 'bank' && Math.abs(W - 2.4) < 0.01 && Math.abs(H - 3.6) < 0.01)) continue;      // (the bank's arched doorways are dressed in facades.js)
    const street = A && B ? 0 : A ? -1 : 1;                 // the face (±z of the wall) that looks on to the street; 0 = a doorway between two rooms
    const ix = o.x - (street || 1) * nx * (o.t / 2 + 0.5), iz = o.z - (street || 1) * nz * (o.t / 2 + 0.5), door = Math.abs(world.groundAt(ix, iz, o.y0 + 0.3, 0) - o.y0) < 0.08;
    const S = village || o.m === 'stucco' ? 'woodDark' : 'stoneTrim', MT = village || o.m === 'brick' || o.m === 'stucco' ? 'woodDark' : 'bronze';
    kit.with(new THREE.Matrix4().makeRotationY(o.yaw).setPosition(o.x, o.y0, o.z).multiply(new THREE.Matrix4().makeScale(1, 1, street < 0 ? -1 : 1)), () => dress(kit, W, H, o.t, street !== 0, door, S, MT));
    count++;
  }
  if (!count) return null;
  const built = kit.build(), geo = {};
  for (const key in built) geo[key] = [boxUV(built[key], texSize[key] || 2)];
  return { geo, count };
}
