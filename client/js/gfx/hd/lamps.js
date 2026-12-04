// Light fittings. The generators mark every lamp with a plain box (material lampN, or lamp in the tunnels): a white brick
// under a ceiling or on a wall. Each one is recognised by its size and drawn as the fitting it stands for:
//   0.3 x 0.14 x 0.3 on a rod      an enamelled shade on a flex, with its ceiling rose and a bulb
//   0.5 x 0.14 x 0.2 over a door   a swan-neck wall lamp (the hut gates); the same on the lilong gates and the pontoon posts
//   0.2 x 0.3 x 0.2 on a wall      a well-glass fitting in a wire guard, on a bracket
//   tunnel lamps                   an oblong bulkhead fitting with a guard, under the beam or the roof
// What glows keeps the material of the box it replaces, so dusk still lights it. Small enough for every quality setting.
import * as THREE from 'three';
import { Kit } from './build.js';
import { boxUV } from './facades.js';

const eq = (a, b) => Math.abs(a - b) < 0.006, IRON = 'metalDark';

/** enamelled shade with its lampholder and bulb; origin where the flex or the arm enters, mouth 0.15 m below */
function shade(kit, glow, seg) {
  kit.latheY(IRON, [[0.19, -0.15], [0.197, -0.144], [0.19, -0.136], [0.15, -0.1], [0.095, -0.066], [0.056, -0.05], [0.046, -0.03], [0.046, 0], [0.03, 0.012], [0.001, 0.012]], seg);
  kit.latheY(glow, [[0.001, -0.049], [0.04, -0.051], [0.09, -0.071], [0.146, -0.105], [0.185, -0.141], [0.19, -0.15]], seg);            // the white inside, facing down
  kit.rod(glow, [0, -0.048, 0], [0, -0.084, 0], 0.015, 0.015, 8);
  kit.add(glow, new THREE.SphereGeometry(0.034, Math.max(8, seg - 4), 7).scale(1, 1.18, 1).translate(0, -0.108, 0));
}

/** hanging lamp: origin at the centre of the old box, the flex runs `up` metres to whatever is overhead */
function pendant(kit, glow, up, seg) {
  kit.at(0, 0.085, 0, () => shade(kit, glow, seg));
  kit.rod(IRON, [0, 0.09, 0], [0, up, 0], 0.006, 0.006, 5, false);
  kit.latheY(IRON, [[0.001, up - 0.046], [0.018, up - 0.044], [0.044, up - 0.02], [0.047, up + 0.004]], seg);
}

/** swan-neck: origin on the wall (+z out), the shade hangs `reach` metres out with its top `sy` above the origin */
function swanNeck(kit, glow, reach, sy, seg) {
  kit.rod(IRON, [0, 0, -0.004], [0, 0, 0.022], 0.058, 0.05, seg);
  kit.rod(IRON, [0, 0, 0.02], [0, 0, 0.05], 0.022, 0.018, 8);
  kit.tube(IRON, [[0, 0, 0.03], [0, 0.02, 0.1], [0, sy + 0.17, reach * 0.5], [0, sy + 0.21, reach - 0.1], [0, sy + 0.13, reach - 0.006], [0, sy, reach]], 0.013, 7);
  kit.at(0, sy, reach, () => shade(kit, glow, seg));
}

/** the same on top of a post: origin at the top of the post, the shade hangs `reach` metres towards +z */
function postLamp(kit, glow, reach, seg) {
  kit.rod(IRON, [0, -0.06, 0], [0, 0.03, 0], 0.066, 0.058, seg);
  kit.tube(IRON, [[0, 0, 0], [0, 0.2, 0], [0, 0.38, reach * 0.22], [0, 0.44, reach * 0.62], [0, 0.39, reach - 0.03], [0, 0.27, reach]], 0.016, 7);
  kit.at(0, 0.27, reach, () => shade(kit, glow, seg));
}

/** well-glass on a bracket: origin on the wall (+z out) at the centre of the old box */
function wellGlass(kit, glow, seg) {
  kit.box(IRON, 0.085, 0.15, 0.024, 0, 0.09, 0.008, 0.006);
  kit.tube(IRON, [[0, 0.05, 0.01], [0, 0.12, 0.05], [0, 0.165, 0.1], [0, 0.14, 0.11]], 0.011, 6);
  kit.at(0, 0.04, 0.11, () => {
    kit.latheY(IRON, [[0.064, 0], [0.069, 0.01], [0.062, 0.05], [0.032, 0.085], [0.016, 0.1], [0.001, 0.1]], seg);
    kit.latheY(glow, [[0.001, -0.165], [0.03, -0.158], [0.05, -0.13], [0.056, -0.08], [0.056, 0.004]], seg);
    for (let k = 0; k < 6; k++) kit.at(0, 0, 0, () => kit.tube(IRON, [[0.068, 0.004, 0], [0.068, -0.08, 0], [0.061, -0.135, 0], [0.036, -0.168, 0], [0, -0.178, 0]], 0.0045, 4), (k * Math.PI) / 3);
    kit.add(IRON, new THREE.TorusGeometry(0.068, 0.005, 5, seg).rotateX(Math.PI / 2).translate(0, -0.07, 0));
  });
}

/** oblong bulkhead fitting under a beam: origin on the underside, long axis x */
function bulkhead(kit, glow, len, wid, seg) {
  const a = len / 2 - 0.03, b = wid / 2 - 0.018, dep = 0.078;
  kit.box(IRON, len, 0.04, wid, 0, -0.015, 0, 0.012);
  kit.add(glow, new THREE.SphereGeometry(1, seg, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(a, dep, b).translate(0, -0.034, 0));
  // guard: one wire the long way round and three hoops across, standing 12 mm off the glass
  const half = (fn) => { const pts = []; for (let k = 0; k <= 8; k++) pts.push(fn(Math.cos((k / 8) * Math.PI), Math.sin((k / 8) * Math.PI))); kit.tube(IRON, pts, 0.005, 4); };
  half((c, s) => [(a + 0.012) * c, -0.03 - (dep + 0.012) * s, 0]);
  for (const x of [-a * 0.5, 0, a * 0.5]) { const f = Math.sqrt(1 - (x / a) ** 2); half((c, s) => [x, -0.03 - (dep + 0.012) * f * s, (b + 0.012) * f * c]); }
}

/** → { skip: Set(world pieces), geo: { material: [geometry] }, count } or null */
export function hdLamps(world, gfx, texSize) {
  const P = world.pieces, kit = new Kit(), skip = new Set(), seg = gfx && gfx.qualityName === 'low' ? 10 : 16;
  // the underside of whatever is straight overhead (flat boxes only), within `max` metres
  const overhead = (x, y, z, max) => {
    let best = Infinity;
    for (const p of P) {
      if (p.k !== 'box' || p.tilt || p.m === 'lampN' || p.m === 'lamp' || skip.has(p)) continue;
      const bot = p.y - p.sy / 2; if (bot < y - 0.005 || bot > y + max || bot >= best) continue;
      const c = Math.cos(p.yaw || 0), s = Math.sin(p.yaw || 0), dx = x - p.x, dz = z - p.z;
      if (Math.abs(dx * c - dz * s) <= p.sx / 2 && Math.abs(dx * s + dz * c) <= p.sz / 2) best = bot;
    }
    return best;
  };
  // which way a wall lamp looks: towards the light it stands for, snapped to the box's own axes
  const facing = (p) => {
    let best = null, bd = 9;
    for (const l of world.lamps || []) { const dd = Math.hypot(l.x - p.x, l.z - p.z); if (dd < bd && Math.abs(l.y - p.y) < 1.5) { bd = dd; best = l; } }
    if (!best || bd < 0.05) return null;
    const yaw = p.yaw || 0, a = Math.atan2(best.x - p.x, best.z - p.z);
    return yaw + Math.round((a - yaw) / (Math.PI / 2)) * (Math.PI / 2);
  };
  let count = 0;
  P.forEach((p, i) => {
    if (p.k !== 'box' || (p.m !== 'lampN' && p.m !== 'lamp')) return;
    const top = p.y + p.sy / 2;
    if (eq(p.sx, 0.3) && eq(p.sy, 0.14) && eq(p.sz, 0.3)) {                                  // hanging lamp and its rod
      const rod = [P[i + 1], P[i - 1]].find((q) => q && q.k === 'box' && eq(q.sx, 0.03) && eq(q.sy, 0.5) && eq(q.x, p.x) && eq(q.z, p.z));
      skip.add(p); if (rod) skip.add(rod);
      const ceil = overhead(p.x, top, p.z, 3);
      kit.at(p.x, p.y, p.z, () => pendant(kit, p.m, ceil < Infinity ? Math.max(0.2, ceil - p.y) : 0.55, seg));
    } else if (eq(p.sx, 0.5) && eq(p.sy, 0.14) && eq(p.sz, 0.2)) {                           // over the hut doors
      const ry = facing(p); if (ry === null) return;
      skip.add(p); kit.at(p.x - Math.sin(ry) * 0.1, p.y + 0.02, p.z - Math.cos(ry) * 0.1, () => swanNeck(kit, p.m, 0.44, -0.02, seg), ry);
    } else if (eq(p.sx, 0.28) && eq(p.sy, 0.2) && eq(p.sz, 0.3)) {                           // lilong gates: on the side wall of the lane, 0.56 m to the west
      skip.add(p); kit.at(p.x - 0.56, p.y + 0.02, p.z, () => swanNeck(kit, p.m, 0.56, 0, seg), Math.PI / 2);
    } else if (eq(p.sx, 0.36) && eq(p.sy, 0.15) && eq(p.sz, 0.35)) {                         // on a pontoon post
      const post = P.find((q) => q.k === 'pole' && Math.hypot(q.x - p.x, q.z - p.z) < 0.12 && Math.abs(q.y + q.h - top) < 0.3), ry = facing(p);
      if (!post || ry === null) return;
      skip.add(p); kit.at(post.x, post.y + post.h, post.z, () => postLamp(kit, p.m, 0.52, seg), ry);
    } else if (eq(p.sx, 0.2) && eq(p.sy, 0.3) && eq(p.sz, 0.2)) {                            // wall lamp
      const ry = facing(p); if (ry === null) return;
      skip.add(p); kit.at(p.x - Math.sin(ry) * 0.1, p.y, p.z - Math.cos(ry) * 0.1, () => wellGlass(kit, p.m, seg), ry);
    } else if (p.m === 'lamp' && p.sy <= 0.13 && p.sx >= 0.39 && p.sx <= 0.51) {             // tunnel lamps
      const up = overhead(p.x, top - 0.02, p.z, 0.3);
      skip.add(p); kit.at(p.x, up < Infinity ? up : top, p.z, () => bulkhead(kit, p.m, p.sx, p.sz, seg), p.yaw || 0);
    } else return;
    count++;
  });
  if (!count) return null;
  const built = kit.build(), geo = {};
  for (const key in built) geo[key] = [boxUV(built[key], (texSize && texSize[key]) || 2)];
  return { skip, geo, count };
}
