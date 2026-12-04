// Scanned surface materials (Poly Haven, CC0) for the world's walls, ground and roofs.
// The procedural canvas textures stay as the instant fallback: each material is switched over when its files have loaded,
// and keeps its fallback if they are missing or the quality preset is `low`.
// Files: client/assets/tex/<set>_{d,n,arm}.webp, built by tools/assets/build-textures.mjs.
import * as THREE from 'three';

const DIR = '/assets/tex/';
// material → [set, metres one tile covers, tint, { rough: roughness scale, ns: normal strength, ao, metal, env }]
export const PBR = {
  // the Bund
  granite: ['ashlar', 2.6, 0xd9d6cc, { ns: 1.0 }], granitD: ['ashlar', 3.8, 0xa59f92, { ns: 1.3 }], stoneTrim: ['stone_smooth', 2.6, 0xe6e0d0, { ns: 0.6 }],
  stucco: ['stucco', 3.4, 0xe9dfc6, { ns: 0.8 }], brickG: ['brick_grey', 1.3, 0xb9bfc2, { ns: 1.1 }],
  asphalt: ['asphalt', 4.2, 0x8f9094, { ns: 1.0, env: 0.2 }], paving: ['flags', 3.0, 0xd2cdc2, { ns: 1.0, env: 0.4 }], marbleF: ['granite_floor', 2.3, 0xbdb8b0, { rough: 0.55, ns: 0.5, env: 0.6 }],
  copper: ['patina', 1.6, 0x86c2aa, { ns: 0.7, rough: 0.9 }], bronze: ['patina', 1.1, 0x94835c, { ns: 0.9, rough: 0.8, metal: 0.6 }], zinc: ['patina', 1.9, 0xaab4ba, { ns: 0.6, rough: 0.8, metal: 0.4 }],
  // shared with the village
  brick: ['brick', 1.25, 0xffffff, { ns: 1.1 }],
  plaster: ['plaster', 2.2, 0xdcd6c8, { ns: 0.9 }], plasterY: ['plaster', 2.2, 0xdcc08a, { ns: 0.9 }], plasterR: ['plaster', 2.2, 0xd2a592, { ns: 0.9 }], plasterC: ['plaster', 2.2, 0xe0ddd3, { ns: 0.9 }],
  cobble: ['cobble', 2.0, 0xd0cdc6, { ns: 1.2 }], stone: ['ashlar_dark', 2.4, 0xcfcabf, { ns: 1.2 }], concrete: ['concrete', 2.7, 0xd6d3ca, { ns: 0.9 }],
  tile: ['roof_clay', 3.2, 0xf2ece4, { ns: 1.2 }], slate: ['roof_slate', 2.6, 0xb9c2cc, { ns: 1.1 }], shingle: ['roof_shingle', 2.2, 0xc8c2b6, { ns: 1.2 }],
  planks: ['planks', 1.8, 0xd9cdbc, { ns: 1.0 }], planksDark: ['planks_dark', 2.0, 0xb0a698, { ns: 1.0 }], woodFloor: ['planks_floor', 2.0, 0xc6b9a6, { ns: 0.9 }], woodDark: ['planks_old', 1.6, 0x8a7a68, { ns: 1.0 }],
  shutter: ['planks_neutral', 1.6, 0x7f9a84, { ns: 0.9 }],
  metal: ['corrugated', 2.7, 0xc4c8c4, { ns: 1.0, metal: 0.3, rough: 0.85 }],
  canvas: ['linen', 0.6, 0x7e8260, { ns: 0.8 }], awning: ['linen', 0.7, 0xb85040, { ns: 0.9 }],
  metalDark: ['paint', 1.4, 0x343b40, { ns: 0.8, rough: 1.8, metal: 0.7 }],
};
// metres per tile the geometry's UVs were laid out for (scenery.js TEX_SIZE); the texture's own repeat makes up the difference

const loader = new THREE.TextureLoader(), cache = new Map();
function loadSet(name, aniso) {
  let p = cache.get(name);
  if (!p) {
    const one = (suffix, srgb) => new Promise((res, rej) => loader.load(`${DIR}${name}_${suffix}.webp`, (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; res(t); }, undefined, rej));
    p = Promise.all([one('d', true), one('n', false), one('arm', false)]).then(([d, n, arm]) => ({ d, n, arm }));
    cache.set(name, p);
  }
  return p;
}
const rep = (t, k) => { const c = t.clone(); c.repeat.set(k, k); c.needsUpdate = true; return c; };

/** switch one material to a scanned set. texSize = metres per UV unit of the geometry it is used on */
export function applySet(mat, texSize, [set, size, tint, o = {}], aniso = 8) {
  return loadSet(set, aniso).then((s) => {
    const k = texSize / size;
    mat.map = rep(s.d, k); mat.normalMap = rep(s.n, k); mat.roughnessMap = rep(s.arm, k); mat.aoMap = mat.roughnessMap; mat.aoMapIntensity = o.ao ?? 0.85;
    mat.normalScale = new THREE.Vector2(o.ns ?? 1, o.ns ?? 1); mat.roughness = o.rough ?? 1; mat.metalness = o.metal ?? 0; if (o.env != null) mat.envMapIntensity = o.env;
    mat.color.setHex(tint); mat.needsUpdate = true;
    return mat;
  }).catch(() => mat);
}

/** every world material that has a scanned set; returns a promise that settles when all of them are in */
export function hdMaterials(M, TEX_SIZE, gfx) {
  if (!gfx || gfx.qualityName === 'low') return Promise.resolve(false);
  const aniso = Math.min(8, gfx.maxAniso || 4), jobs = [];
  for (const k in PBR) if (M[k] && M[k].isMeshStandardMaterial) jobs.push(applySet(M[k], TEX_SIZE[k] || 2, PBR[k], aniso));
  return Promise.all(jobs).then(() => true);
}
