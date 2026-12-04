// The Bund's own scenery: everything that is specific to the Shanghai map and is not plain boxes from the world generator.
//   near:  trams, motor cars, rickshaws, tarpaulined cargo, benches, kiosks, bollards, tram wires, laundry in the lilong,
//          shop signs and neon, the customs-house clocks
//   water: the Huangpu and Suzhou Creek, sampans and lighters at the quay, junks and freighters out in the stream
//   far:   Pootung's godowns and chimneys across the river, the Garden Bridge and the big brick mansion block north of the
//          creek, the Bund running on south, the roofs and towers of the city to the west
// Nothing here collides: what you can touch comes from shared/bund.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from '/shared/util.js';
import { clockOf } from './environment.js';
import { createWater } from './hd/water.js';
import { hdStreet } from './hd/street.js';
import { sampanParts, lighterParts, tugParts, boatMaterials } from './hd/boats.js';
import { hdFacade } from './hd/skyline.js';
import { hdCargo } from './hd/cargo.js';
import { hdFurniture } from './hd/furniture.js';
import { hdBroadleaf, leafMaterial } from './hd/trees.js';
import { junkParts, freighterParts, sailMaterial } from './hd/ships.js';

const clean = (g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; };
const mg = (list) => mergeGeometries(list.map(clean));
const B = (sx, sy, sz, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
const RB = (sx, sy, sz, x = 0, y = 0, z = 0, r = 0.12) => new RoundedBoxGeometry(sx, sy, sz, 2, r).translate(x, y, z);
const CY = (r0, r1, h, x = 0, y = 0, z = 0, seg = 12) => new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z);
const wheel = (r, w, x, y, z) => new THREE.CylinderGeometry(r, r, w, 14).rotateX(Math.PI / 2).translate(x, y, z);

export function createCity(world, T, gfx, M) {
  const group = new THREE.Group(), rnd = mulberry32(1950), { QZ, WL, SHORE, CREEK0, CREEK1 } = world.bund, YV = 1.2;
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
  const add = (geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; group.add(m); return m; };
  const d = new THREE.Object3D(), col = new THREE.Color();
  const inst = (geo, mat, list, fn, shadow = true) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => { d.position.set(it.x, it.y, it.z); d.rotation.set(it.roll || 0, it.yaw || 0, 0, 'YXZ'); d.scale.set(1, 1, 1); fn && fn(it, i, im); d.updateMatrix(); im.setMatrixAt(i, d.matrix); });
    im.castShadow = shadow; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere(); group.add(im); return im;
  };
  const night = [];                                   // [material, emissive intensity at full night]
  const glow = (m, k) => { night.push([m, k]); return m; };
  const P = world.props, smokes = [];

  // ================================================================ street furniture and vehicles
  const dark = std({ color: 0x20252a, roughness: 0.6, metalness: 0.5 }), glass = std({ color: 0x10171c, roughness: 0.15, metalness: 0.7 }), rubber = std({ color: 0x121314, roughness: 0.95 });
  const hd = !!gfx && gfx.qualityName !== 'low';     // detailed models (hd/*.js); the simple ones below are what the low setting draws
  if (hd) for (const pair of hdStreet({ inst, P })) night.push(pair);
  if (!hd) {
    // trams: long axis along local x. Green below the waist, cream above, a clerestory roof and a trolley pole.
    const list = P.tram.map((t) => ({ ...t, roll: t.wreck ? 0.05 : 0 }));
    const body = [B(9.9, 1.2, 2.3, 0, 1.3, 0), B(1.0, 1.9, 2.1, -5.2, 1.5, 0), B(1.0, 1.9, 2.1, 5.2, 1.5, 0)], upper = [B(9.9, 0.18, 2.3, 0, 1.98, 0), B(9.9, 0.2, 2.3, 0, 2.86, 0)], wins = [], iron = [B(9.2, 0.45, 1.9, 0, 0.5, 0), B(10.9, 0.12, 2.2, 0, 0.74, 0)], roof = [RB(11.1, 0.2, 2.5, 0, 3.05, 0, 0.09), B(8.4, 0.2, 1.2, 0, 3.24, 0)];
    for (let i = 0; i < 8; i++) { const x = -4.34 + i * 1.24; upper.push(B(0.2, 0.72, 2.3, x - 0.62, 2.42, 0)); wins.push(B(1.04, 0.72, 2.24, x, 2.42, 0)); }
    upper.push(B(0.2, 0.72, 2.3, 4.96, 2.42, 0));
    for (const s of [-1, 1]) { wins.push(B(0.06, 0.8, 1.7, s * 5.72, 2.3, 0)); upper.push(B(1.0, 0.2, 2.1, s * 5.2, 2.56, 0)); iron.push(B(0.5, 0.14, 2.3, s * 5.9, 0.62, 0), CY(0.07, 0.07, 0.14, s * 5.72, 1.3, 0)); for (const z of [-0.78, 0.78]) iron.push(wheel(0.42, 0.14, s * 2.6, 0.42, z)); }
    iron.push(new THREE.CylinderGeometry(0.035, 0.035, 4.4, 5).rotateZ(1.05).translate(-1.4, 4.35, 0), B(0.5, 0.2, 0.5, 0.4, 3.4, 0));
    const tint = (it, i, im) => { if (it.wreck) im.setColorAt(i, col.setRGB(0.42, 0.4, 0.37, THREE.SRGBColorSpace)); else im.setColorAt(i, col.setRGB(1, 1, 1, THREE.SRGBColorSpace)); };
    inst(mg(body), std({ color: 0x2d5c3f, roughness: 0.55 }), list, tint); inst(mg(upper), std({ color: 0xd9cfae, roughness: 0.6 }), list, tint);
    inst(mg(wins), glass, list); inst(mg(iron), dark, list); inst(mg(roof), std({ color: 0x777c7c, roughness: 0.7 }), list, tint);
  }
  if (!hd) {
    // motor cars of the forties: long bonnet, separate wings, a rounded cabin
    const body = [RB(2.3, 0.62, 1.62, -0.55, 0.98, 0, 0.22), RB(1.75, 0.56, 1.3, 1.25, 0.84, 0, 0.2), RB(2.0, 0.6, 1.44, -0.55, 1.5, 0, 0.26), RB(0.9, 0.5, 1.5, -1.85, 0.86, 0, 0.2)];
    for (const s of [-1, 1]) body.push(RB(1.3, 0.34, 0.34, 1.35, 0.6, s * 0.78, 0.15), RB(1.25, 0.34, 0.34, -1.4, 0.6, s * 0.78, 0.15), B(1.5, 0.05, 0.3, -0.05, 0.42, s * 0.84));
    const trim = [B(0.1, 0.12, 1.7, 2.2, 0.5, 0), B(0.1, 0.12, 1.7, -2.3, 0.5, 0), B(0.06, 0.4, 0.5, 2.14, 0.88, 0)], wins = [B(0.05, 0.4, 1.2, 0.47, 1.52, 0), B(0.05, 0.36, 1.1, -1.57, 1.52, 0), B(1.6, 0.36, 1.46, -0.55, 1.54, 0)], tyres = [], lamps = [];
    for (const s of [-1, 1]) { tyres.push(wheel(0.36, 0.2, 1.35, 0.36, s * 0.78), wheel(0.36, 0.2, -1.4, 0.36, s * 0.78)); lamps.push(new THREE.SphereGeometry(0.13, 10, 8).translate(2.06, 0.92, s * 0.6)); }
    const COL = [[0.05, 0.05, 0.06], [0.3, 0.07, 0.07], [0.12, 0.17, 0.24]];
    inst(mg(body), std({ color: 0xffffff, roughness: 0.32, metalness: 0.35 }), P.car, (it, i, im) => im.setColorAt(i, col.setRGB(...COL[it.c % 3], THREE.SRGBColorSpace)));
    inst(mg(trim), std({ color: 0xb9bcc0, roughness: 0.25, metalness: 0.9 }), P.car); inst(mg(wins), glass, P.car); inst(mg(tyres), rubber, P.car); inst(mg(lamps), std({ color: 0xd8d2b8, roughness: 0.2, metalness: 0.4 }), P.car);
  }
  if (!hd) {
    // rickshaws: two tall wheels, a seat under a folded hood, shafts resting on the ground
    const frame = [B(0.9, 0.08, 0.9, 0, 0.72, 0), B(0.08, 0.6, 0.9, -0.42, 1.05, 0), B(0.9, 0.3, 0.06, 0, 0.9, 0.44), B(0.9, 0.3, 0.06, 0, 0.9, -0.44)], hood = [new THREE.CylinderGeometry(0.5, 0.5, 0.92, 10, 1, true, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(-0.5).translate(-0.3, 1.25, 0)], wheels = [];
    for (const s of [-1, 1]) { wheels.push(new THREE.TorusGeometry(0.52, 0.03, 6, 18).translate(0, 0.55, s * 0.52)); for (let a = 0; a < 6; a++) wheels.push(B(1.0, 0.02, 0.02).rotateZ(a * 0.524).translate(0, 0.55, s * 0.52)); frame.push(B(2.0, 0.05, 0.05).rotateZ(-0.27).translate(1.35, 0.42, s * 0.36)); }
    frame.push(B(0.05, 0.05, 0.78, 2.3, 0.16, 0));
    inst(mg(frame), std({ color: 0x1c1c1e, roughness: 0.5, metalness: 0.3 }), P.rickshaw); inst(mg(hood), std({ color: 0x2a2623, roughness: 0.9, side: THREE.DoubleSide }), P.rickshaw); inst(mg(wheels), dark, P.rickshaw);
    inst(B(0.8, 0.12, 0.8, 0.02, 0.82, 0), std({ color: 0x7a2420, roughness: 0.8 }), P.rickshaw);
  }
  if (hd) for (const [geo, mat, shadow] of hdCargo(P.cargo, M, Math.min(8, gfx.maxAniso || 4))) add(geo, mat, shadow);     // modelled piles (hd/cargo.js)
  else {
    // cargo under tarpaulin: a unit stack scaled per pile, roped down
    const tarp = [RB(1, 1, 1, 0, 0.5, 0, 0.07)], rope = [];
    for (const u of [-0.25, 0.25]) rope.push(B(1.03, 0.03, 0.03, 0, 0.72, u), B(0.03, 1.0, 0.03, 0.51, 0.5, u), B(0.03, 1.0, 0.03, -0.51, 0.5, u));
    const sc = (it) => d.scale.set(it.w, it.h, it.l), TC = [[0.38, 0.4, 0.3], [0.45, 0.4, 0.3], [0.33, 0.36, 0.36]];
    inst(mg(tarp), std({ map: T.fabric.map, normalMap: T.fabric.normalMap, color: 0xffffff, roughness: 0.95 }), P.cargo, (it, i, im) => { sc(it); im.setColorAt(i, col.setRGB(...TC[i % 3], THREE.SRGBColorSpace)); });
    inst(mg(rope), std({ color: 0x8a7a58, roughness: 1 }), P.cargo, sc, false);
  }
  if (hd) hdFurniture({ inst, P, M, aniso: Math.min(8, gfx.maxAniso || 4) });      // modelled benches, kiosks, bollards and tram poles (hd/furniture.js)
  else {
    inst(mg([B(1.8, 0.06, 0.42, 0, 0.44, 0), B(1.8, 0.36, 0.05, 0, 0.72, 0.2), B(0.06, 0.44, 0.4, -0.8, 0.22, 0), B(0.06, 0.44, 0.4, 0.8, 0.22, 0), B(0.05, 0.5, 0.05, -0.8, 0.66, 0.2), B(0.05, 0.5, 0.05, 0.8, 0.66, 0.2)]), std({ map: T.planks.map, color: 0x3f5a46, roughness: 0.8 }), P.bench);
    inst(mg([B(2.2, 2.1, 2.0, 0, 1.05, 0), B(2.6, 0.12, 2.5, 0, 2.2, 0), B(2.0, 0.06, 0.5, 0, 0.98, 1.2)]), std({ map: T.planks.map, color: 0x35513f, roughness: 0.8 }), P.kiosk);
    inst(mg([B(1.5, 0.9, 0.06, 0, 1.5, 1.01)]), glass, P.kiosk, null, false);
    inst(mg([new THREE.PlaneGeometry(2.5, 0.9).rotateX(-1.0).translate(0, 1.95, 1.5)]), std({ map: T.fabric.map, color: 0xa3402f, side: THREE.DoubleSide, roughness: 0.95 }), P.kiosk);
    inst(mg([CY(0.2, 0.15, 0.5), new THREE.SphereGeometry(0.19, 10, 6).translate(0, 0.52, 0)]), dark, P.bollard);
  }
  {
    // tram overhead: posts down the middle of the road with a bracket to each side, two contact wires the length of the Bund
    const posts = P.pole.filter((p) => p.kind === 'wire');
    if (!hd) inst(mg([CY(0.11, 0.08, 6.6), B(0.07, 0.07, 3.6, 0, 6.0, 0), B(0.05, 0.3, 0.05, 0, 5.85, -1.4), B(0.05, 0.3, 0.05, 0, 5.85, 1.5)]), dark, posts);
    const wires = [B(250, 0.025, 0.025, 0, YV + 5.75, 3.6), B(250, 0.025, 0.025, 0, YV + 5.75, 6.5)];
    add(mg(wires), dark, false);
    // lilong: bamboo poles across the lane with the washing out
    const lanes = P.pole.filter((p) => p.kind === 'laundry'), bamboo = [], cloth = [], cc = [];
    for (const l of lanes) for (let i = 0; i < 4; i++) {
      const z = l.z - 4.5 + i * 3 + rnd(), y = l.y + rnd() * 1.6;
      bamboo.push(B(3.3, 0.05, 0.05, l.x, y, z));
      for (let j = 0; j < 4; j++) { const w = 0.45 + rnd() * 0.3, h = 0.6 + rnd() * 0.6, g = new THREE.PlaneGeometry(w, h).translate(l.x - 1.2 + j * 0.8, y - h / 2 - 0.03, z); cloth.push(g); const k = [[0.86, 0.84, 0.78], [0.45, 0.55, 0.7], [0.75, 0.42, 0.38], [0.5, 0.6, 0.5]][(i + j * 3) % 4]; for (let v = 0; v < 6; v++) cc.push(...k); }
    }
    if (bamboo.length) { add(mg(bamboo), std({ color: 0xb49a5a }), false); const g = mg(cloth); g.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3)); add(g, std({ vertexColors: true, side: THREE.DoubleSide, roughness: 1 }), false); }
  }

  // ================================================================ signs: one atlas of name boards, lit ones glow after dark
  {
    const SZ = 2048, cv = document.createElement('canvas'); cv.width = cv.height = SZ; const g = cv.getContext('2d');
    const PAL = [['#17130f', '#e2c36a'], ['#15301f', '#ecd9a0'], ['#7c1a16', '#f3ead6'], ['#101d33', '#e9eef2']], FONT = '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", "NSimSun", "Microsoft YaHei", serif';
    g.fillStyle = '#000'; g.fillRect(0, 0, SZ, SZ);
    const plain = [], neon = []; let cx = 0, cy = 0, rowH = 0;
    for (const s of [...world.signs.filter((s) => !s.v), ...world.signs.filter((s) => s.v)]) {      // boards first, then the hanging signs: rows of one height pack tightly
      const v = !!s.v, ph = v ? Math.min(230, Math.round(48 * (s.h / s.w))) : 48, pw = v ? 48 : Math.min(400, Math.round(48 * (s.w / s.h)));
      if (cx + pw + 2 > SZ) { cx = 0; cy += rowH + 2; rowH = 0; }
      if (cy + ph > SZ) break;
      rowH = Math.max(rowH, ph);
      const [bg, fg] = PAL[s.c % 4];
      g.fillStyle = bg; g.fillRect(cx, cy, pw, ph); g.strokeStyle = fg; g.lineWidth = 2; g.strokeRect(cx + 3, cy + 3, pw - 6, ph - 6);
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      const chars = [...s.text], n = chars.length;
      if (v) { const fs = Math.min(36, (ph - 14) / n); g.font = `900 ${fs}px ${FONT}`; chars.forEach((c, i) => g.fillText(c, cx + pw / 2, cy + 7 + (ph - 14) * ((i + 0.5) / n))); }
      else { const fs = Math.min(32, (pw - 18) / n); g.font = `900 ${fs}px ${FONT}`; chars.forEach((c, i) => g.fillText(c, cx + 9 + (pw - 18) * ((i + 0.5) / n), cy + ph / 2 + 2)); }
      const geo = new THREE.PlaneGeometry(s.w, s.h), uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx + uv.getX(i) * pw) / SZ, 1 - (cy + (1 - uv.getY(i)) * ph) / SZ);
      geo.rotateY(s.yaw).translate(s.x, s.y, s.z);
      (s.neon ? neon : plain).push(geo);
      if (v) (s.neon ? neon : plain).push(B(0.06, s.h + 0.1, 0.06).rotateY(s.yaw).translate(s.x, s.y, s.z));       // the iron it hangs from
      cx += pw + 2;
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = Math.min(8, gfx.maxAniso || 4);
    // (a board hangs a few centimetres in front of its wall: the depth offset keeps the two apart at any distance)
    const PO = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 };
    if (plain.length) add(mg(plain), glow(std({ map: tex, emissiveMap: tex, emissive: new THREE.Color(1, 0.92, 0.8), emissiveIntensity: 0, side: THREE.DoubleSide, roughness: 0.7, ...PO }), 0.35), false);
    if (neon.length) add(mg(neon), glow(std({ map: tex, emissiveMap: tex, emissive: new THREE.Color(1, 0.75, 0.6), emissiveIntensity: 0, side: THREE.DoubleSide, roughness: 0.5, ...PO }), 2.6), false);
  }

  // ================================================================ the customs-house clocks
  const hands = [];
  {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d');
    g.fillStyle = '#e9e2cc'; g.beginPath(); g.arc(128, 128, 126, 0, 7); g.fill(); g.strokeStyle = '#2a2622'; g.lineWidth = 8; g.beginPath(); g.arc(128, 128, 120, 0, 7); g.stroke();
    g.fillStyle = '#2a2622'; for (let i = 0; i < 60; i++) { g.save(); g.translate(128, 128); g.rotate((i / 60) * 6.2832); g.fillRect(-(i % 5 ? 1 : 4), -112, i % 5 ? 2 : 8, i % 5 ? 8 : 22); g.restore(); }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const face = glow(std({ map: tex, emissiveMap: tex, emissive: new THREE.Color(1, 0.9, 0.7), emissiveIntensity: 0, roughness: 0.6 }), 1.6), hm = new THREE.MeshBasicMaterial({ color: 0x18140f });
    for (const c of world.clocks) {
      const o = new THREE.Group(); o.position.set(c.x, c.y, c.z); o.rotation.y = c.yaw; group.add(o);
      o.add(new THREE.Mesh(new THREE.CircleGeometry(c.r, 40), face));
      const h = new THREE.Mesh(B(0.2, c.r * 0.55, 0.03, 0, c.r * 0.24, 0.04), hm), m = new THREE.Mesh(B(0.13, c.r * 0.86, 0.03, 0, c.r * 0.38, 0.07), hm); o.add(h, m); hands.push([h, m]);
    }
  }

  // ================================================================ the river
  const waterN = T.rock.normalMap.clone(); waterN.wrapS = waterN.wrapT = THREE.RepeatWrapping; waterN.repeat.set(180, 70); waterN.needsUpdate = true;
  const hdWater = createWater(world.bund, gfx);          // waves, silt, foam at the quay (hd/water.js); the plain material below is the low-quality fallback
  const water = hdWater ? hdWater.material : std({ color: 0x5a5a45, roughness: 0.16, metalness: 0.0, normalMap: waterN, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.15 });
  { const g1 = new THREE.PlaneGeometry(2600, SHORE - QZ + 40).rotateX(-Math.PI / 2).translate(0, WL, (SHORE + QZ) / 2 + 10), g2 = new THREE.PlaneGeometry(CREEK1 - CREEK0, 900).rotateX(-Math.PI / 2).translate((CREEK0 + CREEK1) / 2, WL, QZ - 449);
    const m = add(mg([g1, g2]), water, false); m.receiveShadow = true; }

  // ---- boats. Hulls sit in the water; a few drift with the tide.
  const drift = [];
  const wood = std({ color: 0x5b4632, roughness: 0.9 }), mat = std({ color: 0x8a7b58, roughness: 1, side: THREE.DoubleSide }), sail = std({ color: 0x8c5236, roughness: 1, side: THREE.DoubleSide }), hullK = std({ color: 0x1d2024, roughness: 0.7 }), white = std({ color: 0xd9d6cc, roughness: 0.7 }), rust = std({ color: 0x6b2f22, roughness: 0.8 }), buff = std({ color: 0xb9955a, roughness: 0.7 });
  const boat = (parts, x, z, yaw, speed = 0) => { const o = new THREE.Group(); for (const [geo, m] of parts) { const k = new THREE.Mesh(geo, m); k.castShadow = Math.abs(z) < 120; o.add(k); } o.position.set(x, WL, z); o.rotation.y = yaw; group.add(o); if (speed) drift.push({ o, speed, x, ph: rnd() * 6 }); else drift.push({ o, speed: 0, ph: rnd() * 6, bob: 1 }); return o; };
  const hull = (l, h, w) => { const g = new THREE.BoxGeometry(l, h, w, 6, 1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = Math.abs(p.getX(i)) / (l / 2), k = 1 - Math.pow(t, 2.4) * 0.82; p.setZ(i, p.getZ(i) * k); if (p.getY(i) > 0) p.setY(i, p.getY(i) + Math.pow(t, 2) * h * 0.45); } g.computeVertexNormals(); return g.translate(0, h * 0.3, 0); };
  let sampanG = [[mg([hull(6.2, 0.7, 1.5), B(5.2, 0.05, 1.2, 0, 0.5, 0)]), wood], [new THREE.CylinderGeometry(0.72, 0.72, 2.4, 10, 1, true, -Math.PI / 2, Math.PI).rotateZ(Math.PI / 2).translate(-0.3, 0.5, 0), mat], [B(0.05, 0.05, 4.2).rotateX(0.5).translate(-2.9, 1.2, 0.8), wood]];
  let lighterG = [[mg([hull(19, 1.9, 5.2), B(15, 0.1, 4.6, 0, 1.3, 0)]), hullK], [mg([RB(6, 1.5, 3.8, -3, 2.0, 0, 0.3), RB(5, 1.2, 3.6, 3.4, 1.85, 0, 0.3)]), std({ color: 0x55584a, roughness: 1 })]];
  const junkG = () => { const sails = []; for (const [x, h, w] of [[-4.6, 9, 4.6], [0.6, 12.5, 6.4], [5.2, 7.5, 3.8]]) { const g = new THREE.PlaneGeometry(w, h - 2, 1, 6).rotateY(0.5 + rnd() * 0.3).translate(x, h / 2 + 2.4, 0); sails.push(g); }
    return [[mg([hull(17, 2.6, 4.6), B(4.6, 2.2, 4.2, -6, 2.6, 0), B(13, 0.1, 4, 0.5, 1.75, 0)]), wood], [mg(sails), sail], [mg([CY(0.12, 0.08, 10.5, -4.6, 1.6, 0, 6), CY(0.14, 0.09, 14, 0.6, 1.6, 0, 6), CY(0.1, 0.07, 9, 5.2, 1.6, 0, 6)]), wood]]; };
  let tugG = [[mg([hull(13, 2, 3.8)]), hullK], [mg([RB(4.4, 1.9, 2.6, -0.6, 2.3, 0, 0.2), B(2, 0.9, 2.2, -0.4, 3.6, 0)]), white], [mg([CY(0.42, 0.38, 2.6, 1.4, 2.2, 0, 10)]), buff], [B(13.2, 0.3, 3.9, 0, 0.42, 0), rust]];
  const freighterG = (l) => [[mg([hull(l, 7, l * 0.13), B(l * 0.9, 0.3, l * 0.115, 0, 5.3, 0)]), hullK], [B(l * 1.0, 1.0, l * 0.118, 0, 0.9, 0), rust], [mg([RB(l * 0.2, 4.6, l * 0.105, -l * 0.04, 7.6, 0, 0.3), B(l * 0.16, 2.2, l * 0.09, -l * 0.04, 11, 0), B(l * 0.08, 2.4, l * 0.1, l * 0.38, 6.4, 0)]), white],
    [mg([CY(1.5, 1.4, 6, -l * 0.07, 12, 0, 12)]), buff], [mg([CY(1.52, 1.42, 1.6, -l * 0.07, 16.4, 0, 12), CY(0.18, 0.12, 15, l * 0.2, 5.4, 0, 6), CY(0.18, 0.12, 15, -l * 0.27, 5.4, 0, 6), B(8, 0.14, 0.14, l * 0.2, 15, 0).rotateZ(0), B(0.14, 0.14, 7, -l * 0.27, 14, 0)]), hullK]];
  let junkHD = null, freighterHD = null;      // modelled junks and steamers (hd/ships.js)
  if (hd) { const bm = boatMaterials(M), list = (parts) => Object.keys(parts).filter((k) => bm[k]).map((k) => [parts[k], bm[k]]); sampanG = list(sampanParts()); lighterG = list(lighterParts()); tugG = list(tugParts()); night.push([bm.lamp, 2]);
    bm.sail = sailMaterial(Math.min(8, gfx.maxAniso || 4)); junkHD = (yaws) => list(junkParts(yaws)); freighterHD = (l) => list(freighterParts(l)); }
  for (const [x, z, yaw] of [[-49, QZ + 17.4, 0.05], [-66.5, QZ + 13, 1.5], [11.5, QZ + 16.6, 3.1], [-9, QZ + 3.2, 0.02], [24, QZ + 2.8, 3.2], [38, QZ + 4.4, 0.1], [70.5, QZ + 12, 1.62], [-28, QZ + 3.4, 3.1], [-92, QZ + 3, 0.04], [96, QZ + 5, 3.0], [-14, QZ + 9, 0.6]]) boat(sampanG, x, z, yaw);
  for (const [x, z, yaw] of [[52, QZ + 19.6, 0.02], [-36, QZ + 9, 0.06], [110, QZ + 14, 0.1]]) boat(lighterG, x, z, yaw);
  boat(tugG, 3, QZ + 19.2, 0.03);
  for (const [x, z, yaw, sp] of [[-180, 120, 0.2, 1.3], [60, 170, 3.0, -1.1], [240, 95, 0.1, 1.6], [-320, 230, 3.2, -0.9], [420, 300, 0.2, 1.2], [-40, 330, 0.0, 0.8], [150, 400, 3.1, -1.0]]) boat(junkHD ? junkHD([0.5 + rnd() * 0.3, 0.5 + rnd() * 0.3, 0.5 + rnd() * 0.3]) : junkG(), x, z, yaw, sp);
  boat(tugG, -140, 150, 0, 2.6); boat(sampanG, 90, 70, 0.3, 0.7); boat(sampanG, -70, 85, 3.3, -0.6);
  for (const [x, z, yaw, l] of [[-150, 255, 0.06, 92], [190, 215, 3.2, 78], [470, 330, 0.1, 104], [-430, 150, 3.1, 70]]) boat(freighterHD ? freighterHD(l) : freighterG(l), x, z, yaw);

  // ================================================================ far city
  // window-grid facades (one tile = 6 bays x 6 floors, 18 m square): three wall colours, each with its own lit-window map for the night
  const facade = (wall, lit, kind) => {
    if (hd) { const f = hdFacade(wall, lit, kind, Math.min(8, gfx.maxAniso || 4)); return glow(std({ map: f.map, emissiveMap: f.em, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0, roughnessMap: f.rough, roughness: 1 }), 1.5); }
    const mk = (fn) => { const c = document.createElement('canvas'); c.width = c.height = 256; fn(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
    const r = mulberry32(wall.length * 77 + 5);
    const map = mk((g) => { g.fillStyle = wall; g.fillRect(0, 0, 256, 256); for (let j = 0; j < 6; j++) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, j * 42.67 + 39, 256, 3); for (let i = 0; i < 6; i++) { g.fillStyle = '#1a2026'; g.fillRect(i * 42.67 + 12, j * 42.67 + 9, 19, 26); } } });
    const em = mk((g) => { g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) if (r() < lit) { g.fillStyle = r() < 0.3 ? '#ffe2a8' : '#f0b060'; g.fillRect(i * 42.67 + 12, j * 42.67 + 9, 19, 26); } });
    return glow(std({ map, emissiveMap: em, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0, roughness: 0.92 }), 1.5);
  };
  const FM = { stone: facade('#a8a294', 0.3, 'stone'), brick: facade('#7a4a3a', 0.26, 'brick'), cream: facade('#cfc3a2', 0.3, 'cream'), grey: facade('#7f8488', 0.2, 'grey') }, FG = { stone: [], brick: [], cream: [], grey: [] };
  // a block with metre-true window UVs; the roof takes a plain corner of the tile
  const tower = (m, x0, x1, y0, y1, z0, z1) => {
    const sx = x1 - x0, sy = y1 - y0, sz = z1 - z0, g = new THREE.BoxGeometry(sx, sy, sz), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) { const f = (i / 4) | 0, u = uv.getX(i), v = uv.getY(i); if (f === 2 || f === 3) uv.setXY(i, 0.01, 0.99); else uv.setXY(i, (u * (f < 2 ? sz : sx)) / 18, (v * sy) / 18); }
    FG[m].push(g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  };
  const misc = { stone: [], dark: [], tile: [], green: [], brick: [] };
  // ---- north: the Garden Bridge over the creek mouth, the big stepped mansion block and its neighbours in Hongkew
  {
    const bx0 = CREEK0 - 5, bx1 = CREEK1 + 5, z0 = -1, z1 = 17, deckY = YV + 1.6;
    misc.dark.push(B(bx1 - bx0, 0.5, z1 - z0, (bx0 + bx1) / 2, deckY - 0.25, (z0 + z1) / 2));
    for (const x of [CREEK0 + 1, (CREEK0 + CREEK1) / 2, CREEK1 - 1]) misc.stone.push(B(3.2, 4.4, z1 - z0 + 3, x, deckY - 2.7, (z0 + z1) / 2));
    for (const [xa, xb] of [[CREEK0 + 1, (CREEK0 + CREEK1) / 2], [(CREEK0 + CREEK1) / 2, CREEK1 - 1]]) for (const z of [z0 + 0.4, z1 - 0.4]) {
      const n = 8, L = xb - xa, top = (t) => deckY + 1.2 + Math.sin(t * Math.PI) * 6.2;
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n, xa0 = xa + L * t0, xa1 = xa + L * t1, ya = top(t0), yb = top(t1), len = Math.hypot(xa1 - xa0, yb - ya);
        misc.dark.push(B(len + 0.1, 0.36, 0.36).rotateZ(Math.atan2(yb - ya, xa1 - xa0)).translate((xa0 + xa1) / 2, (ya + yb) / 2, z));
        misc.dark.push(B(0.22, ya - deckY, 0.22, xa0, (ya + deckY) / 2, z));
        const dl = Math.hypot(xa1 - xa0, yb - deckY); misc.dark.push(B(dl, 0.16, 0.16).rotateZ((i % 2 ? -1 : 1) * Math.atan2(i % 2 ? ya - deckY : yb - deckY, xa1 - xa0)).translate((xa0 + xa1) / 2, (deckY + (i % 2 ? ya : yb)) / 2, z));
      }
      if (z < 8) for (let i = 0; i <= n; i++) { const t = i / n, y = top(t); misc.dark.push(B(0.2, 0.2, z1 - z0 - 0.8, xa + L * t, y, (z0 + z1) / 2)); }
    }
    for (const x of [bx0 + 1.5, bx1 - 1.5]) misc.stone.push(B(5, 2.12, z1 - z0 + 4, x, YV + 0.46, (z0 + z1) / 2));          // abutments (their top 8 cm under the deck's: never in one plane with it)
    const X = CREEK1 + 12;                      // Hongkew side
    tower('brick', X, X + 56, YV, YV + 30, -46, -6); tower('brick', X + 9, X + 47, YV + 30, YV + 52, -40, -12); tower('brick', X + 18, X + 38, YV + 52, YV + 70, -34, -18); tower('brick', X + 23, X + 33, YV + 70, YV + 77, -30, -22);
    tower('cream', X + 4, X + 38, YV, YV + 19, 22, 46); tower('stone', X + 60, X + 100, YV, YV + 24, -30, 8); tower('cream', X + 46, X + 86, YV, YV + 15, 24, 44); tower('grey', X + 108, X + 150, YV, YV + 20, -44, -6); tower('brick', X + 100, X + 130, YV, YV + 17, 16, 46);
    tower('stone', X + 160, X + 215, YV, YV + 22, -38, 20); tower('brick', X + 230, X + 290, YV, YV + 16, -30, 30);
    misc.tile.push(B(34, 0.6, 24, X + 21, YV + 19.3, 34), B(40, 0.6, 20, X + 66, YV + 15.3, 34)); misc.dark.push(B(600, 0.2, 24, X + 290, YV + 0.1, 8));
    // quay wall north of the creek and the creek's own walls
    misc.stone.push(B(700, 3.6, 1.4, CREEK1 + 350, YV - 1.7, QZ + 0.6), B(1.4, 3.6, 900, CREEK0 - 0.2, YV - 1.7, QZ - 449), B(1.4, 3.6, 900, CREEK1 + 0.2, YV - 1.7, QZ - 449));
  }
  // ---- south: the Bund runs on — more fronts, the road and the quay
  {
    let x = -134; const KM = ['stone', 'cream', 'stone', 'grey', 'cream', 'stone', 'brick', 'cream', 'stone', 'grey'];
    for (let i = 0; i < 10; i++) { const w = 22 + ((i * 37) % 17), h = 19 + ((i * 53) % 15), m = KM[i]; tower(m, x - w, x, YV, YV + h, -40, -10); if (i % 3 === 0) tower(m, x - w * 0.7, x - w * 0.3, YV + h, YV + h + 8, -30, -12); if (i % 4 === 1) misc.green.push(new THREE.SphereGeometry(4, 16, 8, 0, 6.3, 0, 1.57).translate(x - w / 2, YV + h, -18)); x -= w + (i % 2 ? 9 : 4); }
    misc.dark.push(B(480, 0.2, 22, -370, YV + 0.02, 5)); misc.stone.push(B(480, 0.2, 20, -370, YV + 0.02, 26), B(600, 3.6, 1.4, -430, YV - 1.7, QZ + 0.6));
    if (hd) {      // the avenue's trees: the far version of the modelled plane tree (hd/trees.js)
      const list = []; for (let i = 0; i < 9; i++) list.push({ x: -150 - i * 34, y: YV, z: 24, yaw: i * 2.4 });
      const tree = hdBroadleaf().far, grow = (it, i, im) => { d.scale.setScalar(1.05 + (i % 3) * 0.08); if (im.material.vertexColors) im.setColorAt(i, col.setHSL(0.26, 0.3, 0.6)); };
      inst(tree.trunk, std({ color: 0x5a5046, roughness: 1 }), list, grow, false); inst(tree.foliage, leafMaterial({ value: 0 }, T.leaves, Math.min(8, gfx.maxAniso || 4)), list, grow, false);
    } else for (let i = 0; i < 9; i++) { const x = -150 - i * 34; misc.green.push(new THREE.SphereGeometry(3.4, 8, 6).scale(1, 0.8, 1).translate(x, YV + 5.4, 24)); misc.dark.push(CY(0.25, 0.2, 4, x, YV, 24, 6)); }
    for (let i = 0; i < 4; i++) { const x = -168 - i * 70; misc.dark.push(B(16, 0.5, 6, x, WL + 0.5, QZ + 12), B(3, 0.3, 9, x, YV - 0.5, QZ + 5)); }
  }
  // ---- west: roofs to the horizon, with the towers of Nanking Road and the race-course quarter standing out of them
  {
    const walls = [], roofs = [], WC = [[0.5, 0.5, 0.5], [0.62, 0.55, 0.46], [0.45, 0.33, 0.28], [0.66, 0.62, 0.55]], RC = [[0.5, 0.26, 0.2], [0.3, 0.32, 0.36], [0.44, 0.24, 0.19], [0.36, 0.3, 0.27]];
    for (let z = -92; z > -520; z -= 21) for (let x = -520; x < 430; x += 26 + ((x * 7 + z * 3) & 7)) {
      if (x > 36 && x < 60 && z > -330) continue;                        // Nanking Road
      const w = 18 + rnd() * 8, dd = 13 + rnd() * 5, h = 6.5 + rnd() * 4 + (rnd() < 0.08 ? 8 : 0);
      walls.push({ x: x + rnd() * 3, y: YV + h / 2, z: z + rnd() * 3, w, h, d: dd, c: (rnd() * 4) | 0 }); roofs.push({ x: walls[walls.length - 1].x, y: YV + h, z: walls[walls.length - 1].z, w: w + 0.6, h: 2.4 + rnd(), d: dd + 0.6, c: (rnd() * 4) | 0 });
    }
    inst(B(1, 1, 1), std({ color: 0xffffff, roughness: 0.95 }), walls, (it, i, im) => { d.scale.set(it.w, it.h, it.d); im.setColorAt(i, col.setRGB(...WC[it.c], THREE.SRGBColorSpace)); }, false);
    const prism = new THREE.BufferGeometry(); { const p = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 1, 0, -0.5, 0, -0.5, 0.5, 1, 0, -0.5, 1, 0, 0.5, 0, 0.5, -0.5, 0, 0.5, -0.5, 1, 0, 0.5, 0, 0.5, -0.5, 1, 0, 0.5, 1, 0, -0.5, 0, 0.5, -0.5, 0, -0.5, -0.5, 1, 0, 0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 1, 0]; prism.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); prism.computeVertexNormals(); }
    inst(prism, std({ color: 0xffffff, roughness: 0.9 }), roofs, (it, i, im) => { d.scale.set(it.w, it.h, it.d); im.setColorAt(i, col.setRGB(...RC[it.c], THREE.SRGBColorSpace)); }, false);
    // landmarks: a dark stepped tower (the tallest thing in the city), two department-store spires on Nanking Road, a few big blocks
    tower('brick', -70, -44, YV, YV + 46, -352, -326); tower('brick', -66, -48, YV + 46, YV + 70, -348, -330); tower('brick', -62, -52, YV + 70, YV + 86, -344, -334);
    for (const [x, z, h] of [[22, -236, 30], [66, -282, 34]]) { tower('cream', x - 18, x + 18, YV, YV + h, z - 16, z + 16); tower('cream', x - 5, x + 5, YV + h, YV + h + 16, z + 6, z + 16); misc.stone.push(CY(4.2, 2.6, 10, x, YV + h + 16, z + 11, 8), CY(2.4, 0.3, 12, x, YV + h + 26, z + 11, 8)); }
    for (const [x, z, w, dd, h, m] of [[-150, -180, 40, 30, 28, 'stone'], [130, -170, 36, 28, 24, 'grey'], [-260, -250, 50, 34, 22, 'cream'], [210, -300, 44, 30, 30, 'stone'], [-10, -150, 34, 26, 26, 'stone'], [-200, -400, 46, 32, 34, 'grey'], [300, -200, 40, 30, 20, 'brick'], [100, -420, 50, 36, 26, 'cream']]) tower(m, x - w / 2, x + w / 2, YV, YV + h, z - dd / 2, z + dd / 2);
    misc.dark.push(B(11.6, 0.2, 280, 48, YV + 0.03, -230));                                  // Nanking Road's tarmac
    for (const [x, z, h] of [[-330, -160, 38], [-380, -300, 44], [250, -440, 40], [370, -260, 36]]) chimney(x, z, h);
  }
  // ---- east: Pootung — a low shore of godowns, wharves, oil tanks and mill chimneys
  function chimney(x, z, h) { misc.brick.push(CY(1.7, 1.0, h, x, YV, z, 10)); smokeAt(x, YV + h, z); }
  function smokeAt(x, y, z) { smokes.push({ x, y, z }); }
  {
    misc.stone.push(B(2400, 3.2, 3, 0, YV - 1.5, SHORE + 1));
    const sheds = [], roofs = [];
    for (let x = -900; x < 900; x += 52 + ((x * 13) & 31)) {
      const w = 36 + rnd() * 22, dd = 20 + rnd() * 14, h = 7 + rnd() * 6, z = SHORE + 14 + dd / 2 + rnd() * 10;
      sheds.push({ x, y: YV + h / 2, z, w, h, d: dd, c: (rnd() * 3) | 0 }); roofs.push({ x, y: YV + h, z, w: w + 1, h: 3 + rnd() * 2, d: dd + 1, c: (rnd() * 3) | 0 });
      if (rnd() < 0.5) misc.dark.push(B(w * 0.7, 0.6, 16, x, WL + 0.6, SHORE - 7));                 // wharf
      if (rnd() < 0.3) { const cx = x + w * 0.2, cz = SHORE + 5; misc.dark.push(B(1.2, 16, 1.2, cx, YV + 8, cz), B(0.7, 0.7, 20, cx, YV + 15.5, cz - 6).rotateX(0)); }
    }
    const SC = [[0.42, 0.4, 0.37], [0.5, 0.36, 0.3], [0.36, 0.38, 0.4]], RC = [[0.3, 0.3, 0.32], [0.42, 0.25, 0.2], [0.33, 0.35, 0.33]];
    inst(B(1, 1, 1), std({ color: 0xffffff, roughness: 0.95 }), sheds, (it, i, im) => { d.scale.set(it.w, it.h, it.d); im.setColorAt(i, col.setRGB(...SC[it.c], THREE.SRGBColorSpace)); }, false);
    const prism = new THREE.BufferGeometry(); { const p = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 1, 0, -0.5, 0, -0.5, 0.5, 1, 0, -0.5, 1, 0, 0.5, 0, 0.5, -0.5, 0, 0.5, -0.5, 1, 0, 0.5, 0, 0.5, -0.5, 1, 0, 0.5, 1, 0, -0.5, 0, 0.5, -0.5, 0, -0.5, -0.5, 1, 0, 0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 1, 0]; prism.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); prism.computeVertexNormals(); }
    inst(prism, std({ color: 0xffffff, roughness: 0.9 }), roofs, (it, i, im) => { d.scale.set(it.w, it.h, it.d); im.setColorAt(i, col.setRGB(...RC[it.c], THREE.SRGBColorSpace)); }, false);
    for (const [x, h] of [[-640, 46], [-410, 52], [-230, 40], [-60, 58], [120, 44], [300, 54], [520, 48], [720, 42]]) chimney(x, SHORE + 60 + ((x * 7) & 31), h);
    for (const x of [-520, -330, 200, 420]) for (let i = 0; i < 3; i++) misc.stone.push(CY(7, 7, 9, x + i * 17, YV, SHORE + 34, 16));
    // the flat country behind: a dark line of trees and a paler one behind it
    misc.green.push(B(2600, 9, 30, 0, YV + 4, SHORE + 130), B(2600, 13, 40, 0, YV + 6, SHORE + 330));
  }
  for (const k of Object.keys(FG)) if (FG[k].length) add(mg(FG[k]), FM[k], false);
  const MM = { stone: std({ color: 0x9a9588, roughness: 0.95 }), dark: std({ color: 0x33383d, roughness: 0.8, metalness: 0.2 }), tile: std({ color: 0x7a3f33, roughness: 0.9 }), green: std({ color: 0x3f5f4c, roughness: 1 }), brick: std({ color: 0x7a4a3c, roughness: 0.95 }) };
  for (const k of Object.keys(misc)) if (misc[k].length) add(mg(misc[k]), MM[k], false);

  // smoke: a few soft puffs leaning downwind from every stack and funnel
  const puffs = [];
  {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.32)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv), sm = new THREE.SpriteMaterial({ map: tex, color: 0x4a4a4c, transparent: true, depthWrite: false, opacity: 0.42 });
    for (const s of smokes) for (let i = 0; i < 6; i++) { const sp = new THREE.Sprite(sm); group.add(sp); puffs.push({ sp, s, i, ph: rnd() * 10 }); }
    group.userData.smokeMat = sm;
  }

  const tmpC = new THREE.Color();
  return {
    group,
    update(time, n, phase, cam) {
      for (const [m, k] of night) m.emissiveIntensity = k * n * (k > 2 ? 0.86 + 0.14 * Math.sin(time * 11) * Math.sin(time * 3.7) : 1);
      if (hdWater) hdWater.update(time, n); else waterN.offset.set(time * 0.006, time * 0.011);
      const h = clockOf(phase ?? 0.2), ah = -((h % 12) / 12) * Math.PI * 2, am = -(h % 1) * Math.PI * 2;
      for (const [hh, mm] of hands) { hh.rotation.z = ah; mm.rotation.z = am; }
      for (const b of drift) {
        if (b.speed) { b.x += b.speed * 0.016; if (b.x > 900) b.x = -900; else if (b.x < -900) b.x = 900; b.o.position.x = b.x; }
        b.o.position.y = WL + Math.sin(time * 0.9 + b.ph) * 0.05; b.o.rotation.z = Math.sin(time * 0.7 + b.ph) * 0.02;
      }
      const day = 1 - n; group.userData.smokeMat.color.setRGB(0.1 + 0.24 * day, 0.1 + 0.24 * day, 0.11 + 0.25 * day);
      for (const p of puffs) { const t = ((time * 0.05 + p.i / 6 + p.ph) % 1), k = t * 46; p.sp.position.set(p.s.x + k * 0.9 + Math.sin(p.ph + t * 5) * 3, p.s.y + 3 + k * 0.5, p.s.z + k * 0.35); const sc = 9 + t * 44; p.sp.scale.set(sc, sc, 1); }
    },
  };
}
