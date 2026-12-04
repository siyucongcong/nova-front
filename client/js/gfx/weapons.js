// AR-7 carbine geometry, built from bevelled side profiles. Gun space: muzzle points -Z, +Y up, bore axis on y = 0.
// Used at full detail by the first-person view model and merged into one vertex-coloured mesh for third person.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const clean = (g) => { const n = g.index ? g.toNonIndexed() : g.clone(); for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; };
export const merge = (list) => mergeGeometries(list.map(clean));

// side profile in (u = toward the muzzle, v = up), extruded to thickness t across the gun
export function prof(pts, t, bevel = 0.003, x = 0) {
  const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
  const d = Math.max(0.0005, t - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 6 });
  return g.translate(0, 0, -d / 2).rotateY(Math.PI / 2).translate(x, 0, 0);
}
export const box = (sx, sy, sz, x, y, z) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
export const rbox = (sx, sy, sz, x, y, z, r = 0.003) => new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(r, sx / 2.1, sy / 2.1, sz / 2.1)).translate(x, y, z);
// cylinder along the bore: from u0 to u1 (forward positive), centred at (x, y)
export const tube = (r, u0, u1, x = 0, y = 0, seg = 14, r1 = r) => new THREE.CylinderGeometry(r1, r, u1 - u0, seg).rotateX(-Math.PI / 2).translate(x, y, -(u0 + u1) / 2);

// Reference points of the rifle in gun space (they match the AR-15 asset; the procedural fallback is close enough)
export const RIFLE = { muzzle: new THREE.Vector3(0, 0, -0.6), grip: new THREE.Vector3(0, -0.095, 0.084), fore: new THREE.Vector3(0, -0.052, -0.222), butt: new THREE.Vector3(0, -0.049, 0.351), sightY: 0.0602, sightZ: -0.036, eject: new THREE.Vector3(0.024, 0.002, -0.017) };

// "AR-15" by IVA (CC BY 4.0), converted by tools in the repo README. Returns merged meshes: full detail for first person
// (magazine separate so it can drop on reload) and a light version for the soldiers. Null if the files are missing.
export async function loadRifle() {
  const L = new GLTFLoader();
  const bake = (gltf, split) => {
    gltf.scene.updateMatrixWorld(true);
    const groups = new Map();
    gltf.scene.traverse((o) => { if (!o.isMesh) return; const k = (split && o.name === 'Mag' ? 'mag|' : 'body|') + o.material.name; if (!groups.has(k)) groups.set(k, { mat: o.material, list: [] }); groups.get(k).list.push(o.geometry.clone().applyMatrix4(o.matrixWorld)); });
    const out = { body: [], mag: [] };
    for (const [k, g] of groups) { g.mat.envMapIntensity = 0.7; g.mat.side = THREE.FrontSide; out[k.split('|')[0]].push({ geometry: merge(g.list), material: g.mat }); }
    return out;
  };
  try { const [a, b] = await Promise.all([L.loadAsync('/assets/rifle.glb'), L.loadAsync('/assets/rifle_lod.glb')]); return { fp: bake(a, true), tp: bake(b, false).body }; }
  catch (e) { console.warn('rifle asset missing, using the procedural rifle', e); return null; }
}

// Returns merged geometries per material slot: metal (anodised receiver), poly (furniture), steel (barrel, small parts), dark (recesses)
export function buildRifle(detail = true) {
  const metal = [], poly = [], steel = [], dark = [];
  // upper + lower receiver
  metal.push(prof([[-0.1, -0.012], [0.112, -0.012], [0.112, 0.026], [0.03, 0.031], [-0.088, 0.031], [-0.1, 0.02]], 0.04, 0.004));
  metal.push(prof([[-0.1, -0.01], [-0.1, -0.04], [-0.08, -0.05], [-0.036, -0.05], [-0.03, -0.044], [0.04, -0.044], [0.046, -0.074], [0.106, -0.066], [0.112, -0.01]], 0.035, 0.004));
  metal.push(box(0.021, 0.006, 0.19, 0, 0.034, -0.01));                                       // flat-top rail bed
  // handguard: octagonal free-float tube with a full-length top rail
  metal.push(new THREE.CylinderGeometry(0.0265, 0.0265, 0.29, 8).rotateY(Math.PI / 8).rotateX(Math.PI / 2).translate(0, 0.002, -0.257));
  metal.push(box(0.021, 0.008, 0.29, 0, 0.031, -0.257), tube(0.0285, 0.108, 0.122, 0, 0.002, 12));
  // barrel, gas block, muzzle brake
  steel.push(tube(0.0088, 0.38, 0.555), tube(0.012, 0.548, 0.602, 0, 0, 12), tube(0.0135, 0.556, 0.566, 0, 0, 12), tube(0.0135, 0.586, 0.596, 0, 0, 12));
  dark.push(tube(0.0062, 0.596, 0.6045, 0, 0, 10));
  // buffer tube + collapsible stock
  steel.push(tube(0.0145, -0.27, -0.098, 0, 0.006));
  poly.push(prof([[-0.14, 0.03], [-0.262, 0.033], [-0.276, 0.022], [-0.278, -0.078], [-0.262, -0.09], [-0.238, -0.072], [-0.2, -0.022], [-0.14, -0.014]], 0.038, 0.006));
  poly.push(rbox(0.04, 0.094, 0.012, 0, -0.03, 0.279, 0.005));                                 // butt pad
  // pistol grip, magazine, trigger group
  poly.push(prof([[-0.079, -0.046], [-0.04, -0.046], [-0.064, -0.132], [-0.07, -0.14], [-0.108, -0.134], [-0.112, -0.124]], 0.03, 0.007));
  poly.push(prof([[0.048, -0.056], [0.102, -0.05], [0.112, -0.118], [0.136, -0.186], [0.08, -0.202], [0.058, -0.128]], 0.024, 0.003));
  steel.push(prof([[-0.036, -0.046], [-0.032, -0.082], [0.036, -0.082], [0.046, -0.07], [0.042, -0.068], [0.033, -0.078], [-0.028, -0.078], [-0.031, -0.046]], 0.012, 0));
  steel.push(prof([[-0.006, -0.046], [0.004, -0.046], [0.0, -0.062], [0.006, -0.072], [0.001, -0.073], [-0.007, -0.062]], 0.006, 0));
  // red-dot optic: base, hood and protected window
  metal.push(rbox(0.034, 0.014, 0.058, 0, 0.044, -0.012, 0.003), rbox(0.005, 0.046, 0.046, 0.0205, 0.074, -0.014, 0.002), rbox(0.005, 0.046, 0.046, -0.0205, 0.074, -0.014, 0.002), rbox(0.046, 0.005, 0.05, 0, 0.0985, -0.014, 0.002));
  steel.push(tube(0.0052, -0.012, 0.0, 0.026, 0.05, 8), box(0.012, 0.01, 0.014, -0.022, 0.046, 0.004));
  // charging handle, forward assist, ejection port cover, controls
  steel.push(box(0.05, 0.007, 0.012, 0, 0.026, 0.1), box(0.012, 0.007, 0.03, 0, 0.026, 0.088));
  steel.push(new THREE.CylinderGeometry(0.0062, 0.0062, 0.016, 8).rotateZ(Math.PI / 2).rotateY(-0.6).translate(0.024, 0.014, 0.06));
  dark.push(box(0.0016, 0.016, 0.052, 0.0206, 0.008, -0.03));
  steel.push(box(0.003, 0.008, 0.056, 0.0218, -0.004, -0.03), box(0.004, 0.012, 0.008, -0.0195, -0.012, 0.012), tube(0.004, -0.004, 0.004, -0.019, -0.03, 8));
  if (detail) {
    for (let u = -0.1; u < 0.4; u += 0.0105) metal.push(box(0.021, 0.0042, 0.0056, 0, 0.0385, -u));          // picatinny teeth
    for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) {
      dark.push(box(0.0016, 0.0085, 0.034, sx * 0.0252, 0.002, -0.158 - i * 0.05));                             // M-LOK slots, sides
      dark.push(box(0.0016, 0.0085, 0.034, sx * 0.018, -0.0165, -0.158 - i * 0.05).rotateZ(0));
    }
    for (let i = 0; i < 5; i++) dark.push(box(0.009, 0.0016, 0.034, 0, -0.0238, -0.158 - i * 0.05));
    for (let i = 0; i < 6; i++) poly.push(box(0.0305, 0.0022, 0.03, 0, -0.07 - i * 0.011, 0.088 + i * 0.003));  // grip ribs
    for (let i = 0; i < 4; i++) poly.push(box(0.0252, 0.002, 0.056, 0, -0.09 - i * 0.026, -0.086 - i * 0.008)); // magazine ribs
    steel.push(rbox(0.012, 0.012, 0.016, 0, 0.041, -0.37, 0.002), rbox(0.012, 0.012, 0.016, 0, 0.041, 0.07, 0.002)); // folded back-up sights
    steel.push(rbox(0.018, 0.02, 0.05, 0.036, 0.004, -0.33, 0.004), tube(0.008, 0.352, 0.362, 0.036, 0.004, 10));    // weapon light
    dark.push(tube(0.0066, 0.3615, 0.3635, 0.036, 0.004, 10));
  }
  return { metal: merge(metal), poly: merge(poly), steel: merge(steel), dark: merge(dark) };
}

// one geometry with vertex colours for the instanced third-person rifles
export function buildRifleLow() {
  const p = buildRifle(false), cols = { metal: [0.1, 0.105, 0.115], poly: [0.055, 0.057, 0.06], steel: [0.2, 0.2, 0.21], dark: [0.02, 0.02, 0.02] };
  const list = [];
  for (const k in p) { const g = p[k], n = g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set(cols[k], i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); list.push(g); }
  return mergeGeometries(list);
}
