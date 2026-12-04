// Models of the five heroes that joined the Vanguard: who wears what, how tall they stand, and their weapons and gadgets.
// Everything here is data plus loading; characters.js builds the skinned templates from it, heroview.js the first-person
// views, herofx.js the turrets, drones and projectiles.
//
// Weapons are stored in "gun space" like the AR-7 (muzzle toward -Z, +Y up, bore on y = 0, metres) and are shifted on
// load by GUNS[name].off, which puts their pistol grip on the AR-7's — so the rifle mocap, the first-person arms and the
// melee animation fit every one of them. All reference points below are given after that shift.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { merge } from './weapons.js';

// hero template -> { height it is scaled to (m), weapon, clips: which locomotion set, tint per material (see TINT in characters.js) }
// tint entry: [rgb, amount, gain, lum lo, lum hi, hue mask] for team 0 and team 1
const two = (a, b, amt, gain = 1.6, lo = 0, hi = 0) => [[a, amt, gain, lo, hi, 0], [b, amt, gain, lo, hi, 0]];
const BLUE = [0.3, 0.46, 0.74], RED = [0.78, 0.3, 0.22];
export const HERO_LOOK = {
  falcon: { height: 1.8, gun: 'sniper', tint: { Soldier_body1: two(BLUE, RED, 0.5, 1.9) } },
  ravager: { height: 1.98, gun: 'shotgun', tint: { MaleBruteA_Bottom5: two(BLUE, RED, 0.75, 2.2), MaleBruteA_Shoes6: two(BLUE, RED, 0.4, 1.6) } },
  beast: { height: 2.35, gun: null, clips: 'beast', tint: { mutant_M: two([0.5, 0.62, 0.8], [0.86, 0.5, 0.42], 0.3, 1.5) } },
  vulcan: { height: 1.94, gun: 'minigun', tint: { VanguardBodyMat: two(BLUE, RED, 0.5, 1.9) } },
  forge: { height: 1.8, gun: 'smg', tint: { Body_MAT: two(BLUE, RED, 0.45, 1.8, 0.02, 0.2) } },
  phantom: { height: 1.76, gun: 'pistol', clips: 'pistol', dual: true, melee: 'blade', tint: { Akai_MAT: two(BLUE, RED, 0.45, 1.8, 0.02, 0.25) } },
};
HERO_LOOK.forge.melee = 'wrench';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// off: shift applied to the model on load. The rest, in shifted gun space: muzzle; sightY: height of the sight line over the
// bore reference; eject: where brass leaves; left: where the support hand goes, relative to the AR-7's handguard; hip / ads:
// where the gun rests on screen (x right, y up, z toward the viewer is +); kick: recoil of the model per round.
// spin: the part of that name turns about the bore (its geometry is re-centred on load and carries `pivot`).
// A gun without an optic is aimed over its iron sights and the crosshair is hidden meanwhile, so the sight line has to be
// exact: the model's sights on x = 0 (`off` centres them, not the receiver: the SMG's body is 11 mm off its sights), sightY
// the height where the front post's tip shows through the rear aperture, ads y = -sightY. Measured off the meshes
// (2026-12-04). dot: a glowing bead on the tip of the front post, on the sight line — the aiming point at night.
// flash: size of the muzzle flash (default 1). A short gun's muzzle is close to the eye: at full size its flash covers the sights.
export const GUNS = {
  sniper: { off: V(0, 0.003, 0.004), muzzle: V(0, 0.003, -0.894), sightY: 0.063, eject: V(0.03, 0.02, -0.02), left: V(0, 0.006, -0.03), hip: [0.11, -0.13, -0.3], ads: [0, -0.063, -0.1], kick: 2.4 },
  shotgun: { off: V(0, 0.02, -0.13), muzzle: V(0, 0.011, -0.669), sightY: 0.042, eject: V(0.03, 0.02, -0.19), left: V(0, 0.012, -0.06), hip: [0.105, -0.125, -0.26], ads: [0, -0.042, -0.1], kick: 2.8 },
  minigun: { off: V(0, -0.195, 0.058), muzzle: V(0, -0.195, -0.853), sightY: 0, eject: V(0.1, -0.2, -0.2), left: V(0, 0, 0), hip: [0.1, -0.1, -0.25], ads: [0.035, -0.085, -0.2], kick: 0.28, spin: 'spin' },
  smg: { off: V(-0.0108, -0.019, -0.076), muzzle: V(0, -0.049, -0.328), sightY: 0.046, dot: V(0, 0.046, -0.2535), eject: V(0.02, -0.009, -0.133), left: V(0, -0.062, 0), hip: [0.1, -0.115, -0.3], ads: [0, -0.046, -0.19], kick: 0.75, flash: 0.4 },
  pistol: { off: V(0, -0.028, -0.068), muzzle: V(0, -0.028, -0.268), sightY: -0.008, eject: V(0.02, -0.01, -0.02), left: V(0, 0, 0), hip: [0.125, -0.09, -0.36], ads: [0.1, -0.065, -0.3], kick: 1.3 },
};
// gadgets and hand weapons keep the space they were converted to (tools/assets/build-weapons.mjs):
//   turret  parts base + head, origin on the ground under the turntable, barrels toward -Z
//   drone   nose toward -Z, origin at its centre          rocket  tip toward -Z, 0.62 m long
//   blade   tip toward -Z, handle z 0 … 0.095              wrench  jaws toward -Z, handle up to z 0.084
//   launcher  muzzle toward -Z at z -0.183, tube up to z 0.767, grip at (0, -0.115, 0.021)       empnade  axis along Z
const PROPS = ['launcher', 'rocket', 'turret', 'drone', 'blade', 'wrench', 'empnade'];

// One GLB -> { <part>: [{ geometry, material }] } with one merged geometry per part and material.
function bake(gltf, off) {
  gltf.scene.updateMatrixWorld(true);
  const groups = new Map();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const part = (o.name || 'body').replace(/_\d+$/, ''), k = part + '|' + o.material.uuid;
    if (!groups.has(k)) groups.set(k, { part, mat: o.material, list: [] });
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (off) g.translate(off.x, off.y, off.z);
    groups.get(k).list.push(g);
  });
  const out = {};
  for (const g of groups.values()) {
    g.mat.envMapIntensity = 0.7; g.mat.side = THREE.FrontSide;
    (out[g.part] ||= []).push({ geometry: merge(g.list), material: g.mat, part: g.part });
  }
  return out;
}

/** { <weapon or prop>: { fp: { part: [...] }, tp: { part: [...] } } } — a missing file leaves that entry out (and says so). */
export async function loadHeroWeapons() {
  const L = new GLTFLoader(), out = {};
  await Promise.all([...Object.keys(GUNS), ...PROPS].map(async (name) => {
    try {
      const [a, b] = await Promise.all([L.loadAsync(`/assets/${name}.glb`), L.loadAsync(`/assets/${name}_lod.glb`)]);
      const off = GUNS[name] ? GUNS[name].off : null;
      out[name] = { fp: bake(a, off), tp: bake(b, off) };
      const G = GUNS[name];
      if (G && G.spin) for (const set of [out[name].fp, out[name].tp]) for (const p of set[G.spin] || []) { p.geometry.translate(-G.muzzle.x, -G.muzzle.y, 0); p.pivot = new THREE.Vector3(G.muzzle.x, G.muzzle.y, 0); }
    } catch (e) { console.warn(`weapon asset ${name} missing`, e); }
  }));
  return out;
}

/** Raw GLTFs of the hero models and the extra clips; characters.js turns them into templates. */
export async function loadHeroModels() {
  const L = new GLTFLoader(), get = (f) => L.loadAsync('/assets/' + f), names = Object.keys(HERO_LOOK);
  const [anims, ...models] = await Promise.all([get('hero_anims.glb'), ...names.flatMap((n) => [get(n + '.glb'), get(n + '_lod.glb')])]);
  const out = { anims: anims.animations, models: {} };
  names.forEach((n, i) => { out.models[n] = [models[i * 2], models[i * 2 + 1]]; });
  return out;
}

/** All parts of a baked model as one flat list (optionally only some parts). */
export const partsOf = (baked, only) => Object.values(baked || {}).flat().filter((p) => !only || only.includes(p.part));
