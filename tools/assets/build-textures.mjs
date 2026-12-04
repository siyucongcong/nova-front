// Surface textures for walls, ground and roofs: Poly Haven scans (CC0) → client/assets/tex/<set>_{d,n,arm}.webp
//
//   node tools/assets/build-textures.mjs <dir with the Poly Haven 1k downloads> [set,set…]
//
// Source files are the 1k JPGs from polyhaven.com named <asset>_Diffuse_1k.jpg, <asset>_nor_gl_1k.jpg, <asset>_arm_1k.jpg
// (arm = ambient occlusion / roughness / metalness in R / G / B). Needs `npm i sharp` somewhere node can find it.
// `neutral` sets are for materials that are tinted in the game (plaster in three colours, painted shutters, tarpaulins):
// their colour map is desaturated and levelled to a light grey so that the tint decides the colour.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const SRC = process.argv[2], ONLY = process.argv[3] ? process.argv[3].split(',') : null;
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../client/assets/tex');
// set name: [Poly Haven asset, { neutral: target mean 0..1, sat: saturation, tint: [r,g,b] multiplier, size: px }]
export const SETS = {
  ashlar: ['stone_tile_wall', {}],
  ashlar_dark: ['large_sandstone_blocks', {}],
  stucco: ['sandstone_blocks_04', {}],
  stone_smooth: ['painted_plaster_wall', { neutral: 0.74, sat: 0.5 }],
  plaster: ['white_plaster_02', { neutral: 0.76, sat: 0.35 }],
  brick: ['red_brick_03', {}],
  brick_grey: ['red_brick_03', { neutral: 0.5, sat: 0.12, tint: [0.93, 1.0, 1.06] }],
  cobble: ['cobblestone_floor_08', {}],
  asphalt: ['asphalt_02', {}],
  flags: ['large_floor_tiles_02', {}],
  granite_floor: ['granite_tile', {}],
  roof_clay: ['roof_09', {}],
  roof_slate: ['roof_slates_03', {}],
  roof_shingle: ['roof_07', {}],
  planks: ['wood_planks', {}],
  planks_dark: ['dark_wooden_planks', {}],
  planks_floor: ['wooden_planks', {}],
  planks_old: ['old_planks_02', {}],
  planks_neutral: ['weathered_brown_planks', { neutral: 0.62, sat: 0.1 }],
  corrugated: ['corrugated_iron_02', {}],
  concrete: ['concrete_wall_008', {}],
  linen: ['rough_linen', { neutral: 0.7, sat: 0.0 }],
  hessian: ['hessian_230', { neutral: 0.66, sat: 0.25 }],
  patina: ['green_metal_rust', { neutral: 0.6, sat: 0.0 }],
  paint: ['blue_metal_plate', { neutral: 0.8, sat: 0.0 }],
  bark: ['bark_platanus', {}],
  bark_pine: ['pine_bark', {}],
};
fs.mkdirSync(OUT, { recursive: true });
const find = (asset, map) => { for (const ext of ['jpg', 'png']) { const f = path.join(SRC, `${asset}_${map}_1k.${ext}`); if (fs.existsSync(f)) return f; } throw new Error(`missing ${asset} ${map}`); };
for (const [name, [asset, o]] of Object.entries(SETS)) {
  if (ONLY && !ONLY.includes(name)) continue;
  const px = o.size || 1024;
  let d = sharp(find(asset, 'Diffuse')).resize(px, px).removeAlpha();
  if (o.neutral != null) {
    const st = await sharp(find(asset, 'Diffuse')).resize(64, 64).removeAlpha().stats(), mean = (st.channels[0].mean * 0.3 + st.channels[1].mean * 0.59 + st.channels[2].mean * 0.11) / 255;
    d = d.modulate({ saturation: o.sat ?? 0.3 }).linear(o.neutral / mean, 0);
    if (o.tint) d = d.recomb([[o.tint[0], 0, 0], [0, o.tint[1], 0], [0, 0, o.tint[2]]]);
  }
  await d.webp({ quality: 86 }).toFile(path.join(OUT, `${name}_d.webp`));
  await sharp(find(asset, 'nor_gl')).resize(px, px).removeAlpha().webp({ quality: 90 }).toFile(path.join(OUT, `${name}_n.webp`));
  await sharp(find(asset, 'arm')).resize(px / 2, px / 2).removeAlpha().webp({ quality: 84 }).toFile(path.join(OUT, `${name}_arm.webp`));
  console.log(name, '←', asset);
}
