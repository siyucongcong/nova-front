// Static world dressing built from the shared world description:
// buildings, barracks, sandbags, obstacles, trees, rocks, flags.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { fbm, lerp, mulberry32 } from '/shared/util.js';
import { TEAMS } from '/shared/config.js';
import { WORLD, rawHeight } from '/shared/world.js';
import { tankGeometry } from './tanks.js';
import { truckParts, howitzerParts, cartParts } from './vehicles.js';
import { hdMaterials, applySet } from './hd/pbr.js';
import { hdWindows } from './hd/windows.js';
import { hdFacades } from './hd/facades.js';
import { hdStatues } from './hd/statues.js';
import { hdOpenings } from './hd/openings.js';
import { hdLamps } from './hd/lamps.js';
import { hdJetty } from './hd/jetty.js';
import { hayParts, logParts, stumpParts, woodpileParts, fencePostGeo } from './hd/farm.js';
import { truckPartsHD } from './hd/truck.js';
import { hdBroadleaf, leafMaterial, lodInstances, pineFar, pineTrunk } from './hd/trees.js';
import { lampPostParts, lampPostMaterials } from './hd/furniture.js';
import { howitzerPartsHD, drumGeo, tyreGeo, roundParts, ammoBoxParts, tentPartsHD } from './hd/camp.js';

const TEX_SIZE = { granite: 3.0, granitD: 3.6, stoneTrim: 3.2, marble: 4, stucco: 3.4, brickG: 1.35, copper: 2, copperB: 2, zinc: 2.4, asphalt: 5, paving: 3.2, marbleF: 2.6, winLit: 2, winDark: 2, bronze: 2.5, plaster: 3.2, plasterY: 3.2, plasterR: 3.2, plasterC: 3.2, tile: 2.4, slate: 1.7, cobble: 1.9, awning: 1.5, lampN: 1, curtain: 1, brick: 1.35, lamp: 1, planks: 2.5, planksDark: 2.5, woodFloor: 2.5, woodDark: 1.6, shingle: 2.0, stone: 2.6, concrete: 3.2, metal: 2.0, metalDark: 2.0, canvas: 1.5, glass: 2, shutter: 2.5, paintY: 1.5 };

function boxGeo(sx, sy, sz, ts, rnd) {
  const g = new THREE.BoxGeometry(sx, sy, sz), uv = g.attributes.uv, ou = rnd(), ov = rnd();
  const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, (uv.getX(k) * dims[f][0]) / ts + ou, (uv.getY(k) * dims[f][1]) / ts + ov); }
  return g;
}
function triGeo(w, h, t) { // gable end: a closed triangular prism (x = thickness, z = along the base, y = up); worldUV textures it
  const hw = w / 2, x = t / 2, P = [], N = [];
  const a1 = [x, 0, -hw], b1 = [x, 0, hw], c1 = [x, h, 0], a2 = [-x, 0, -hw], b2 = [-x, 0, hw], c2 = [-x, h, 0];
  const tri = (p, q, r) => {
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    P.push(...p, ...q, ...r); N.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  };
  tri(a1, c1, b1); tri(a2, b2, c2);                           // the two faces
  tri(a1, b1, b2); tri(a1, b2, a2);                           // underside (stands on the wall)
  tri(b1, c1, c2); tri(b1, c2, b2); tri(a1, a2, c2); tri(a1, c2, c1);   // the two slopes (inside the roof)
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2));
  return g;
}
// Texture coordinates taken from where a surface IS in the world, not from the box it belongs to. Every piece of one wall
// then carries one continuous texture (no seam where two boxes meet, the gable runs on from the wall under it), and two
// boxes of the same material that overlap in one plane show exactly the same texels there, so the overlap cannot flicker.
// grain: boards keep running along the piece's own x axis on floors and other flat tops.
function worldUV(g, yaw, ts, grain) {
  const P = g.attributes.position, N = g.attributes.normal, uv = g.attributes.uv, M = grain ? Math.PI : Math.PI / 2;
  let a = yaw % M; if (a < 0) a += M; if (M - a < 1e-4) a = 0;
  const c = Math.cos(a), s = Math.sin(a);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), nx = N.getX(i), nz = N.getZ(i);
    if (Math.abs(N.getY(i)) > 0.5) uv.setXY(i, (x * c - z * s) / ts, (x * s + z * c) / ts);
    else { const l = Math.hypot(nx, nz) || 1; uv.setXY(i, (x * nz - z * nx) / l / ts, y / ts); }
  }
}
const GRAIN = new Set(['planks', 'planksDark', 'woodFloor', 'woodDark', 'shutter']);
function quonsetGeo(len, r) {
  const arch = new THREE.CylinderGeometry(r, r, len, 22, 1, true, 0, Math.PI);
  const uv = arch.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getY(i) * len) / 2, (uv.getX(i) * Math.PI * r) / 2); // corrugations run over the arch
  arch.rotateZ(Math.PI / 2); arch.rotateY(Math.PI / 2);
  const capA = new THREE.CircleGeometry(r, 22, 0, Math.PI).translate(0, 0, len / 2);
  const capB = new THREE.CircleGeometry(r, 22, 0, Math.PI).rotateY(Math.PI).translate(0, 0, -len / 2);
  for (const c of [capA, capB]) { const u = c.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * r, u.getY(i) * r); }
  return mergeGeometries([arch, capA, capB]);
}
function tentGeo(w, len, h) {
  const hw = w / 2, hl = len / 2, P = [], N = [], U = [], I = [];
  const quad = (a, b, c, d, n) => { const o = P.length / 3; P.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) N.push(...n); U.push(0, 0, len / 1.5, 0, len / 1.5, 2, 0, 2); I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const nl = Math.hypot(h, hw);
  quad([hw, 0, hl], [hw, 0, -hl], [0, h, -hl], [0, h, hl], [h / nl, hw / nl, 0]);
  quad([-hw, 0, -hl], [-hw, 0, hl], [0, h, hl], [0, h, -hl], [-h / nl, hw / nl, 0]);
  for (const s of [1, -1]) { const o = P.length / 3; P.push(-hw, 0, s * hl, hw, 0, s * hl, 0, h, s * hl); N.push(0, 0, s, 0, 0, s, 0, 0, s); U.push(0, 0, 2, 0, 1, 1.6); if (s > 0) I.push(o, o + 1, o + 2); else I.push(o, o + 2, o + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
  return g;
}

// Foliage should shade like a soft volume: no back-face normal flip, gentle wind.
function foliagePatch(mat, uTime) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  float ph = instanceMatrix[3][0] * 0.31 + instanceMatrix[3][2] * 0.17;
#else
  float ph = 0.0;
#endif
float sw = max(0.0, transformed.y - 1.4);
transformed.x += sin(uTime * 1.3 + ph + transformed.y * 0.45) * 0.02 * sw;
transformed.z += cos(uTime * 1.05 + ph * 1.3 + transformed.y * 0.3) * 0.015 * sw;`);
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  return mat;
}

// Conifer built from drooping branch cards (two crossed planes per branch) instead of stacked cones.
function pineGeo(rnd) {
  const parts = [], H = 10.2, col = (g, base) => { const p = g.attributes.position, n = g.attributes.normal, c = new Float32Array(p.count * 3); for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = p.getY(k), z = p.getZ(k), r = Math.hypot(x, z), l = Math.hypot(x * 0.8, 0.75, z * 0.8) || 1; n.setXYZ(k, (x * 0.8) / l, 0.75 / l, (z * 0.8) / l); const b = base * (0.3 + Math.min(1, r / 2.2) * 0.42); c[k * 3] = b * 0.92; c[k * 3 + 1] = b; c[k * 3 + 2] = b * 0.86; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
  for (let w = 0; w < 15; w++) {
    const t = w / 14, y = 2.1 + t * 7.4, L = lerp(2.75, 0.55, Math.pow(t, 0.85)) * (0.9 + rnd() * 0.2), n = w < 12 ? 6 : 4, droop = lerp(0.42, 0.12, t);
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * 6.283 + w * 0.9 + rnd() * 0.4, len = L * (0.82 + rnd() * 0.3);
      for (const cross of [0, 1]) {
        const g = new THREE.PlaneGeometry(len, len * (cross ? 0.34 : 0.62), 2, 1), p = g.attributes.position;
        if (!cross) g.rotateX(-Math.PI / 2);
        g.translate(len / 2 + 0.06, 0, 0);
        for (let k = 0; k < p.count; k++) { const u = p.getX(k) / len; p.setY(k, p.getY(k) + u * len * 0.1 - Math.pow(u, 1.7) * len * droop - (cross ? len * 0.06 : 0)); }
        g.rotateY(ang); g.translate(0, y + rnd() * 0.25, 0);
        parts.push(col(g, 0.72 + t * 0.4 + rnd() * 0.12));
      }
    }
  }
  for (let i = 0; i < 3; i++) parts.push(col(new THREE.PlaneGeometry(0.5, 1.5).translate(0, 0.75, 0).rotateY(i * 1.047).translate(0, H - 1.3, 0), 1.15));
  return { trunk: new THREE.CylinderGeometry(0.05, 0.28, H, 7, 1).translate(0, H / 2, 0), foliage: mergeGeometries(parts) };
}
function broadleafGeo(rnd) {
  const trunk = mergeGeometries([
    new THREE.CylinderGeometry(0.17, 0.33, 4.6, 7).translate(0, 2.3, 0),
    new THREE.CylinderGeometry(0.07, 0.13, 2.6, 5).translate(0, 1.3, 0).rotateZ(0.75).translate(0, 3.4, 0),
    new THREE.CylinderGeometry(0.06, 0.12, 2.4, 5).translate(0, 1.2, 0).rotateZ(-0.8).rotateY(1.1).translate(0, 3.7, 0),
  ]);
  const blobs = [[0, 5.7, 0, 2.3], [1.4, 4.9, 0.5, 1.7], [-1.3, 5.0, -0.6, 1.8], [0.3, 6.8, -0.4, 1.6], [-0.4, 5.1, 1.4, 1.6], [0.6, 4.6, -1.5, 1.4]];
  const parts = [], center = new THREE.Vector3(0, 5.2, 0), v = new THREE.Vector3(), e = new THREE.Euler();
  for (const [bx, by, bz, r] of blobs) for (let i = 0; i < 9; i++) {
    const p = new THREE.PlaneGeometry(2.5 * (r / 1.7), 2.5 * (r / 1.7));
    e.set(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28); p.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(e));
    v.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(r * 0.62); p.translate(bx + v.x, by + v.y, bz + v.z);
    const pos = p.attributes.position, n = p.attributes.normal, col = new Float32Array(pos.count * 3), shade = 0.7 + rnd() * 0.45;
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k).sub(center).normalize(); v.y += 0.35; v.normalize(); n.setXYZ(k, v.x, v.y, v.z);
      const b = shade * (0.55 + Math.min(1, Math.max(0, (pos.getY(k) - 3.4) / 4)) * 0.6);
      col[k * 3] = b; col[k * 3 + 1] = b; col[k * 3 + 2] = b * 0.9;
    }
    p.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(p);
  }
  return { trunk, foliage: mergeGeometries(parts) };
}
function rockGeo(seed) {
  let g = new THREE.IcosahedronGeometry(1, 3);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = fbm(x * 1.4 + y * 0.8 + 5, z * 1.4 - y * 0.6 + 3, 4, seed), n2 = fbm(x * 4 + 2, z * 4 + y * 3, 2, seed + 7);
    let r = 0.72 + n * 0.62 + (n2 - 0.5) * 0.12;
    const yy = y * r;
    p.setXYZ(i, x * r, yy < -0.35 ? -0.35 + (yy + 0.35) * 0.2 : yy, z * r);
    uv[i * 2] = (Math.atan2(z, x) / 6.2832 + 0.5) * 3; uv[i * 2 + 1] = (y * 0.5 + 0.5) * 2;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export function createScenery(world, T, gfx) {
  const group = new THREE.Group(), rnd = mulberry32(991), uTime = { value: 0 }, unlit = [];
  const std = (t, o = {}) => new THREE.MeshStandardMaterial({ map: t ? t.map : null, normalMap: t ? t.normalMap : null, roughness: 0.9, metalness: 0, ...o });
  const M = {
    brick: std(T.brick, { roughness: 0.93 }), lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 3.1, 1.6) }),
    planks: std(T.planks), planksDark: std(T.planksDark), woodFloor: std(T.planks, { color: 0x9a8a76 }), woodDark: std(T.planks, { color: 0x6a5846 }),
    shingle: std(T.shingle, { roughness: 0.95 }), stone: std(T.stone), concrete: std(T.concrete, { roughness: 0.93 }),
    metal: std(T.metal, { metalness: 0.25, roughness: 0.7, side: THREE.DoubleSide }), metalDark: std(T.paint, { color: 0x2b3135, metalness: 0.7, roughness: 0.5 }),
    shutter: std(T.planks, { color: 0x5b6f5e }),
    // village: lime-washed walls, clay tile and slate roofs, cobbles, market awnings
    plaster: std(T.plaster, { color: 0xd9d3c4, roughness: 0.95 }), plasterY: std(T.plaster, { color: 0xdcc08a, roughness: 0.95 }), plasterR: std(T.plaster, { color: 0xd2a592, roughness: 0.95 }), plasterC: std(T.plaster, { color: 0xdddad0, roughness: 0.95 }),
    tile: std(T.roofTile, { roughness: 0.86 }), slate: std(T.shingle, { color: 0x6a7480, roughness: 0.8 }), cobble: std(T.stone, { color: 0x9a968e, roughness: 0.92 }),
    awning: std(T.fabric, { color: 0xa8483a, side: THREE.DoubleSide }),
    bronze: std(T.paint, { color: 0x5c5340, metalness: 0.7, roughness: 0.48 }),   // statuary bronze, dark with a little green in it: the smooth sheet, not the corrugated one
    // fittings that only come alive after dusk (setNight below drives their glow)
    lampN: new THREE.MeshStandardMaterial({ color: 0x8a8578, roughness: 0.4, emissive: new THREE.Color(1.0, 0.66, 0.3), emissiveIntensity: 0 }),
    curtain: new THREE.MeshStandardMaterial({ color: 0xb9ad94, roughness: 0.95, emissive: new THREE.Color(1.0, 0.6, 0.26), emissiveIntensity: 0 }),
    // the Bund: dressed granite and stucco fronts, grey lilong brick, verdigris and zinc roofs, tarmac and flagstones
    granite: std(T.ashlar, { color: 0xb7b0a0, roughness: 0.88 }), granitD: std(T.ashlar, { color: 0x8d877b, roughness: 0.9 }), stoneTrim: std(T.plaster, { color: 0xd3cdbd, roughness: 0.9 }),
    marble: std(T.plaster, { color: 0xb6afa1, roughness: 0.5, envMapIntensity: 0.6 }), marbleF: std(T.flags, { color: 0x9c968b, roughness: 0.42, envMapIntensity: 0.5 }), stucco: std(T.plaster, { color: 0xd9cba6, roughness: 0.94 }), brickG: std(T.brickPale, { color: 0x6c6f6e, roughness: 0.95 }),
    copper: std(T.metal, { color: 0x6aa58c, metalness: 0.25, roughness: 0.72 }), copperB: std(T.roofTile, { color: 0x5aa0a8, roughness: 0.6 }), zinc: std(T.metal, { color: 0x8a9298, metalness: 0.45, roughness: 0.55 }),
    asphalt: std(T.asphalt, { roughness: 0.96, envMapIntensity: 0.18 }), paving: std(T.flags, { color: 0xb2ac9f, roughness: 0.93, envMapIntensity: 0.5 }),
    winDark: new THREE.MeshStandardMaterial({ color: 0x1a2126, roughness: 0.28, metalness: 0.35, envMapIntensity: 0.4 }),
    winLit: new THREE.MeshStandardMaterial({ color: 0x1a2126, roughness: 0.28, metalness: 0.35, envMapIntensity: 0.4, emissive: new THREE.Color(1.0, 0.72, 0.4), emissiveIntensity: 0 }),
    canvas: std(T.fabric, { color: 0x6c7050, side: THREE.DoubleSide }), glass: std(null, { color: 0x0b1318, roughness: 0.12, metalness: 0.7 }),
    paintY: std(T.concrete, { color: 0xd9a520, roughness: 0.8 }),      // road paint: the edges of the tank bays
    rubber: std(null, { color: 0x141414, roughness: 0.94 }), rope: std(T.burlap, { color: 0xc9b99a, roughness: 1 }),      // tyre fenders and their lashings (hd/jetty.js)
  };

  const hdOn = !!gfx && gfx.qualityName !== 'low';     // detailed models from hd/*.js; the low setting keeps the simple ones
  const hdReady = hdMaterials(M, TEX_SIZE, gfx);      // scanned stone, brick, plaster, paving and roof textures replace the drawn ones as they load
  // ---- weathering shared by the village walls (runs inside each wall material, reading the world position the atmosphere
  // chunk already provides): a painted dado, rain streaks and splash-back dirt, and patches where the render has fallen
  // away to show the brickwork. w = (dado strength, patch amount, 0)
  const weather = (m, dado, w) => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.tBrick = { value: T.brick.map }; sh.uniforms.uDado = { value: new THREE.Color(dado) }; sh.uniforms.uWx = { value: new THREE.Vector3(w[0], w[1], 0) };
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D tBrick; uniform vec3 uDado; uniform vec3 uWx;').replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
#ifdef USE_FOG
{
  vec2 wp = vec2( vFogWorld.x + vFogWorld.z, vFogWorld.y );
  float hgt = vFogWorld.y - 1.2;
  float dado = 1.0 - smoothstep( 0.0, 0.025, hgt - 1.05 - ( atmoNoise( vec2( wp.x * 3.0, 0.5 ) ) - 0.5 ) * 0.03 );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * uDado * 1.35, dado * uWx.x );
  float streak = atmoNoise( vec2( wp.x * 5.0, wp.y * 0.3 ) ) * atmoNoise( wp * 0.6 + 3.1 );
  diffuseColor.rgb *= 1.0 - 0.3 * smoothstep( 0.22, 0.65, streak );
  diffuseColor.rgb *= mix( vec3( 0.6, 0.55, 0.47 ), vec3( 1.0 ), smoothstep( -0.15, 0.7, hgt + ( atmoNoise( wp * 2.3 ) - 0.5 ) * 0.5 ) );
  float pm = atmoNoise( wp * 0.42 + 11.0 ) * 0.62 + atmoNoise( wp * 1.9 ) * 0.28 + atmoNoise( wp * 7.0 ) * 0.1 + ( 1.0 - smoothstep( 0.0, 1.6, hgt ) ) * 0.1 + uWx.y;
  float bare = smoothstep( 0.635, 0.652, pm );
  vec3 brick = texture2D( tBrick, vMapUv * 2.37 ).rgb;
  diffuseColor.rgb = mix( diffuseColor.rgb, brick * 0.85, bare );
  diffuseColor.rgb *= 1.0 - 0.4 * ( smoothstep( 0.6, 0.635, pm ) - bare );
}
#endif`);
    };
  };
  weather(M.plaster, 0x8c9a8e, [1, 0]); weather(M.plasterY, 0x9a8a6a, [1, -0.012]); weather(M.plasterR, 0x8e8078, [1, 0.0]); weather(M.plasterC, 0xffffff, [0, -0.03]); weather(M.brick, 0xffffff, [0, -1]); weather(M.stucco, 0xffffff, [0, -1]); weather(M.granite, 0xffffff, [0, -1]); weather(M.granitD, 0xffffff, [0, -1]); weather(M.brickG, 0xffffff, [0, -1]);

  // ---- static pieces merged per material
  const buckets = {}, mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
  const hdWin = hdWindows(world, M, gfx, TEX_SIZE);      // the flat window boxes of the big fronts become real windows (hd/windows.js)
  if (hdWin) group.add(hdWin.group);
  const hdFac = hdFacades(world, gfx, TEX_SIZE);         // columns, moulded cornices, ribbed domes, balustrades, arches (hd/facades.js)
  if (hdFac) for (const m in hdFac.geo) if (M[m]) (buckets[m] ||= []).push(...hdFac.geo[m]);
  const hdSta = hdStatues(world, gfx, TEX_SIZE);         // the bank's lions and the monument's soldier as sculpture (hd/statues.js)
  if (hdSta) for (const m in hdSta.geo) if (M[m]) (buckets[m] ||= []).push(...hdSta.geo[m]);
  const hdOpen = hdOpenings(world, TEX_SIZE);            // frames, sills and open casements for the doorways and windows the generator leaves as bare holes (hd/openings.js)
  if (hdOpen) for (const m in hdOpen.geo) if (M[m]) (buckets[m] ||= []).push(...hdOpen.geo[m]);
  const hdLamp = hdLamps(world, gfx, TEX_SIZE);         // the box lamps under ceilings, over doors and in the tunnels become real fittings (hd/lamps.js)
  if (hdLamp) for (const m in hdLamp.geo) if (M[m]) (buckets[m] ||= []).push(...hdLamp.geo[m]);
  const hdJet = hdJetty(world, TEX_SIZE);               // rails, fenders, kerbs and a framed shelter for the pontoon jetties (hd/jetty.js)
  if (hdJet) for (const m in hdJet.geo) if (M[m]) (buckets[m] ||= []).push(...hdJet.geo[m]);
  // lamp posts (world.js lampPost: a pole, a foot, an arm and two boxes for the lamp) are drawn as one modelled post (hd/furniture.js)
  const lampSkip = new Set(), lampPosts = [];
  if (hdOn) world.pieces.forEach((p, i) => { const b = world.pieces[i + 1]; if (p.k === 'pole' && p.r === 0.07 && p.h === 4.3 && b && b.k === 'box' && b.sx === 0.3 && b.sy === 0.5 && world.pieces[i + 4] && world.pieces[i + 4].m === 'lampN') { lampPosts.push({ x: p.x, y: p.y, z: p.z, yaw: b.yaw }); for (let k = 0; k < 5; k++) lampSkip.add(world.pieces[i + k]); } });
  let tentExtra = null;
  for (const p of world.pieces) {
    if ((hdWin && hdWin.skip.has(p)) || (hdFac && hdFac.skip.has(p)) || (hdSta && hdSta.skip.has(p)) || (hdLamp && hdLamp.skip.has(p)) || (hdJet && hdJet.skip.has(p)) || lampSkip.has(p)) continue;
    const ts = TEX_SIZE[p.m] || 2;
    let g;
    if (p.k === 'box') g = boxGeo(p.sx, p.sy, p.sz, ts, rnd);
    else if (p.k === 'tri') g = triGeo(p.w, p.h, p.t);
    else if (p.k === 'quonset') g = quonsetGeo(p.len, p.r);
    else if (p.k === 'tent') { if (hdOn) { const tp = tentPartsHD(p.w, p.len, p.h); g = tp.canvas; tentExtra = [['planksDark', tp.wood], ['planks', tp.rope]]; } else g = tentGeo(p.w, p.len, p.h); }
    else if (p.k === 'pole') g = new THREE.CylinderGeometry(p.r, p.r, p.h, 6).translate(0, p.h / 2, 0);
    else if (p.k === 'cyl') { g = new THREE.CylinderGeometry(p.r2 ?? p.r, p.r, p.h, p.seg || 20).translate(0, p.h / 2, 0); const uv = g.attributes.uv, pp = g.attributes.position, nn = g.attributes.normal; for (let i = 0; i < uv.count; i++) { if (Math.abs(nn.getY(i)) > 0.9) uv.setXY(i, pp.getX(i) / ts, pp.getZ(i) / ts); else uv.setXY(i, (uv.getX(i) * 6.283 * p.r) / ts, (uv.getY(i) * p.h) / ts); } }
    else if (p.k === 'dome') g = new THREE.SphereGeometry(p.r, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, p.h / p.r, 1);
    else if (p.k === 'pyr') g = new THREE.ConeGeometry(p.w * 0.7071, p.h, 4, 1).rotateY(Math.PI / 4).translate(0, p.h / 2, 0);
    else if (p.k === 'ring') { g = new THREE.LatheGeometry([new THREE.Vector2(p.r2, 0), new THREE.Vector2(p.r, 0), new THREE.Vector2(p.r, p.h), new THREE.Vector2(p.r2, p.h), new THREE.Vector2(p.r2, 0)], 24).toNonIndexed(); g.computeVertexNormals(); }
    else continue;

    e.set(p.tilt || 0, p.yaw || 0, 0); q.setFromEuler(e); pos.set(p.x, p.y, p.z);
    g.applyMatrix4(mtx.compose(pos, q, one));
    if ((p.k === 'box' && !p.tilt) || p.k === 'tri') worldUV(g, p.yaw || 0, ts, GRAIN.has(p.m));
    (buckets[p.m] ||= []).push(g);
    if (tentExtra) { for (const [m, eg] of tentExtra) (buckets[m] ||= []).push(eg.applyMatrix4(mtx)); tentExtra = null; }      // poles, pegs and guys of a modelled tent
  }
  for (const m in buckets) {
    const list = buckets[m].map((g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; });
    const mesh = new THREE.Mesh(mergeGeometries(list), M[m] || M.concrete);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    buckets[m].forEach((g) => g.dispose());
  }

  // ---- instanced helpers
  const d = new THREE.Object3D(), c = new THREE.Color();
  const inst = (geo, mat, list, fn, shadow = true) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => { d.position.set(it.x, it.y, it.z); d.rotation.set(0, it.yaw || 0, 0); d.scale.setScalar(1); fn && fn(it, i, im); d.updateMatrix(); im.setMatrixAt(i, d.matrix); });
    im.castShadow = shadow; im.receiveShadow = true;
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
    return im;
  };

  // ---- props
  const mg = (list) => mergeGeometries(list.map((g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; }));
  const B = (sx, sy, sz, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
  const instM = (geo, mat, mats, shadow = true) => { if (!geo || !mats.length) return null; const im = new THREE.InstancedMesh(geo, mat, mats.length); mats.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im); return im; };
  const TRS = (x, y, z, rx, ry, rz, s = 1) => { d.position.set(x, y, z); d.rotation.set(rx, ry, rz); d.scale.setScalar(s); d.updateMatrix(); return d.matrix.clone(); };
  d.rotation.order = 'YXZ';
  const cvTex = (w, h, draw) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  // a second instanced mesh riding on the transforms (and tints) of the first: the sawn ends of a log, the twine of a bale
  const twin = (im, geo, mat, shadow = true) => { if (!im || !geo) return null; const t = new THREE.InstancedMesh(geo, mat, im.count); t.instanceMatrix = im.instanceMatrix; if (im.instanceColor) t.instanceColor = im.instanceColor; t.castShadow = shadow; t.receiveShadow = true; t.computeBoundingSphere(); group.add(t); return t; };
  // scanned bark for the modelled timber (the drawn bark is nearly black once it is not on a tree)
  const barkS = (tint) => { const m = std(T.bark, { roughness: 1 }); applySet(m, 1, ['bark', 1.0, tint, { ns: 1.2 }], Math.min(8, gfx.maxAniso || 4)); return m; };
  // sawn end grain: growth rings, a darker heart, drying cracks, the bark as a dark rim
  const cutM = hdOn ? new THREE.MeshStandardMaterial({ roughness: 0.9, map: cvTex(128, 128, (g, w) => {
    const R = w / 2; g.fillStyle = '#3a2e24'; g.fillRect(0, 0, w, w);
    const gr = g.createRadialGradient(R, R, 2, R, R, R * 0.93); gr.addColorStop(0, '#a98253'); gr.addColorStop(0.25, '#c8a373'); gr.addColorStop(1, '#d6b98a'); g.fillStyle = gr; g.beginPath(); g.arc(R, R, R * 0.93, 0, 7); g.fill();
    for (let r = 3; r < R * 0.92; r += 2.2 + Math.random() * 2.4) { g.strokeStyle = '#8a6a44'; g.globalAlpha = 0.3 + Math.random() * 0.35; g.lineWidth = 0.7 + Math.random() * 0.8; g.beginPath(); g.ellipse(R + Math.sin(r) * 1.2, R + Math.cos(r * 1.3) * 1.2, r, r * (0.96 + Math.random() * 0.06), Math.random() * 3, 0, 7); g.stroke(); }
    g.globalAlpha = 0.55; g.strokeStyle = '#4a3624'; for (let k = 0; k < 5; k++) { const a = Math.random() * 7, r0 = Math.random() * R * 0.2, r1 = R * (0.5 + Math.random() * 0.42); g.lineWidth = 0.6 + Math.random(); g.beginPath(); g.moveTo(R + Math.cos(a) * r0, R + Math.sin(a) * r0); g.lineTo(R + Math.cos(a + 0.05) * r1, R + Math.sin(a + 0.05) * r1); g.stroke(); }
    g.globalAlpha = 1;
  }) }) : null;
  const woodGrey = std(T.planks, { color: 0x8c877c }), woodMud = std(T.planksDark, { color: 0x9a8f80 }), olive = std(T.paint, { color: 0x4c5438, roughness: 0.75, metalness: 0.15 }), tyre = std(null, { color: 0x121212, roughness: 0.95 });
  const steelM = std(T.paint, { color: 0x4a4d50, metalness: 0.7, roughness: 0.5 }), rust = std(T.metal, { color: 0x3a2c24, roughness: 1, metalness: 0.1 }), burnt = std(T.paint, { color: 0x1c1a18, roughness: 1 });
  // scanned painted steel instead of the drawn scratches (not on `low`): the tint is brightened because the scan is darker than the drawn texture
  const hdPaint = (m, o = {}, size = 1.6) => { if (hdOn) applySet(m, 2, ['paint', size, new THREE.Color().copy(m.color).multiplyScalar(1.18).getHex(), { ns: 0.8, rough: m.roughness * 3.4, metal: m.metalness, ...o }], Math.min(8, gfx.maxAniso || 4)); return m; };
  hdPaint(olive); hdPaint(steelM); hdPaint(burnt);
  inst(new RoundedBoxGeometry(0.76, 0.26, 0.4, 2, 0.1), std(T.burlap, { roughness: 1 }), world.sandbags, (it, i, im) => { d.rotation.set((rnd() - 0.5) * 0.12, it.yaw, (rnd() - 0.5) * 0.1); c.setScalar(0.75 + rnd() * 0.35); im.setColorAt(i, c); });
  {
    const parts = [boxGeo(0.86, 0.86, 0.86, 1.4, rnd).translate(0, 0.45, 0)];
    for (const a of [-1, 1]) for (const b of [-1, 1]) parts.push(B(0.09, 0.9, 0.05, a * 0.405, 0.45, b * 0.435), B(0.05, 0.9, 0.09, a * 0.435, 0.45, b * 0.405), B(0.9, 0.09, 0.05, 0, 0.45 + a * 0.405, b * 0.435), B(0.05, 0.09, 0.9, b * 0.435, 0.45 + a * 0.405, 0));
    for (const b of [-1, 1]) parts.push(B(1.1, 0.08, 0.045, 0, 0, 0).rotateZ(0.785).translate(0, 0.45, b * 0.437));
    inst(mg(parts), std(T.planks, { color: 0x8d7a5c }), world.props.crate, (it) => d.scale.setScalar(it.s));
  }
  {
    const pts = [[0, 0], [0.29, 0], [0.3, 0.02], [0.3, 0.28], [0.316, 0.3], [0.3, 0.32], [0.3, 0.58], [0.316, 0.6], [0.3, 0.62], [0.3, 0.88], [0.29, 0.9], [0.27, 0.9], [0.27, 0.87], [0, 0.87]].map(([x, y]) => new THREE.Vector2(x, y));
    inst(hdOn ? drumGeo() : new THREE.LatheGeometry(pts, 16), hdPaint(std(T.paint, { metalness: 0.5, roughness: 0.55 })), world.props.barrel, (it, i, im) => { c.set([0x4b5a3c, 0x5a3a2c, 0x3c4348, 0x6a5a34][(rnd() * 4) | 0]); im.setColorAt(i, c); });
  }
  {
    const beam = () => mg([B(0.15, 0.022, 2.2, 0, 0.064, 0), B(0.022, 0.15, 2.2, 0.064, 0, 0)]);
    inst(mg([beam().rotateX(0.62), beam().rotateX(0.62).rotateY(2.094), beam().rotateX(0.62).rotateY(4.188)]).translate(0, 0.62, 0), std(T.metal, { color: 0x6a5546, metalness: 0.5, roughness: 0.85 }), world.props.hedgehog);
  }
  if (hdOn) { const SP = stumpParts(); twin(inst(SP.bark, barkS(0xc0b8ac), world.props.stump, (it) => { d.scale.set(1, it.s, 1); d.rotation.set((rnd() - 0.5) * 0.25, it.yaw, (rnd() - 0.5) * 0.25); }), SP.cut, cutM); }
  else inst(mg([new THREE.CylinderGeometry(0.09, 0.27, 1, 8).translate(0, 0.5, 0), new THREE.ConeGeometry(0.09, 0.09, 5).translate(0.02, 1.04, 0), new THREE.CylinderGeometry(0.03, 0.06, 0.36, 5).translate(0, 0.18, 0).rotateZ(-0.9).translate(0.06, 0.62, 0), new THREE.CylinderGeometry(0.02, 0.05, 0.3, 5).translate(0, 0.15, 0).rotateZ(1.0).rotateY(2).translate(-0.05, 0.8, 0)]),
    std(T.bark, { color: 0x4a443e }), world.props.stump, (it) => { d.scale.set(1, it.s, 1); d.rotation.set((rnd() - 0.5) * 0.25, it.yaw, (rnd() - 0.5) * 0.25); });
  {
    class Coil extends THREE.Curve { getPoint(t, o = new THREE.Vector3()) { const a = t * Math.PI * 2 * 15; return o.set((t - 0.5) * 6.6, 0.55 + Math.cos(a) * 0.44, Math.sin(a) * 0.44); } }
    const parts = [new THREE.TubeGeometry(new Coil(), 260, 0.011, 3, false)];
    for (const x of [-3, 0, 3]) for (const a of [0.55, -0.55]) parts.push(B(0.07, 1.5, 0.07).rotateX(a).translate(x, 0.6, 0));
    inst(mg(parts), std(T.paint, { color: 0x3a3028, metalness: 0.4, roughness: 0.8 }), world.props.wire, null, false);
  }
  // undergrowth, timber, hay, firewood, fences, duckboards
  {
    const parts = [], v = new THREE.Vector3();
    for (let i = 0; i < 9; i++) {
      const p = new THREE.PlaneGeometry(1.25, 1.05); p.rotateX((rnd() - 0.5) * 0.9); p.rotateY(rnd() * 6.28); p.translate((rnd() - 0.5) * 0.7, 0.42 + rnd() * 0.3, (rnd() - 0.5) * 0.7);
      const pp = p.attributes.position, n = p.attributes.normal; for (let k = 0; k < pp.count; k++) { v.fromBufferAttribute(pp, k); v.y = Math.abs(v.y) + 0.8; v.normalize(); n.setXYZ(k, v.x, v.y, v.z); }
      parts.push(p);
    }
    const bm = foliagePatch(new THREE.MeshStandardMaterial({ map: T.leaves, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.9 }), uTime);
    inst(mergeGeometries(parts), bm, world.props.bush, (it, i, im) => { d.scale.set(it.s, it.s * (0.8 + rnd() * 0.5), it.s); if (it.v) c.setHSL(0.14 + rnd() * 0.05, 0.3, 0.4); else c.setHSL(0.26 + rnd() * 0.07, 0.34, 0.3 + rnd() * 0.14); im.setColorAt(i, c); }, false);
  }
  { const LP = hdOn ? logParts() : null; twin(inst(LP ? LP.bark : new THREE.CylinderGeometry(1, 1, 1, 9).rotateX(Math.PI / 2), LP ? barkS(0xc4bcb0) : std(T.bark, { color: 0x6a6258, roughness: 1 }), world.props.log, (it) => { d.position.y = it.y + it.r * 0.8; d.scale.set(it.r, it.r, it.len); d.rotation.set(0, it.yaw, 0); }), LP && LP.cut, cutM); }
  {
    const tint = (it, i, im) => { c.setScalar(0.8 + rnd() * 0.3); im.setColorAt(i, c); };
    if (hdOn) {
      // straw wound round the bale (long strokes one way), and the wound end seen as rings of stalks
      const straw = ['#d8bf6a', '#8f7430', '#c9ad55', '#a58a3c', '#e2cc80', '#7c6428'];
      const hayT = cvTex(256, 256, (g, w, h) => { g.fillStyle = '#ad8f42'; g.fillRect(0, 0, w, h); for (let i = 0; i < 5200; i++) { g.strokeStyle = straw[i % 6]; g.globalAlpha = 0.35 + Math.random() * 0.45; g.lineWidth = 0.6 + Math.random() * 0.9; g.beginPath(); const x = Math.random() * w, y = Math.random() * h, l = 16 + Math.random() * 34; g.moveTo(x, y); g.lineTo(x + l, y + (Math.random() - 0.5) * 5); g.stroke(); if (x + l > w) { g.beginPath(); g.moveTo(x - w, y); g.lineTo(x + l - w, y); g.stroke(); } }
        g.globalAlpha = 0.9; g.fillStyle = '#5e4e2c'; for (const v of [0.3304, 0.4451, 0.5549, 0.6696]) g.fillRect(0, v * h - 1.5, w, 3); g.globalAlpha = 1;      // the twine again, painted under the modelled turns: far off, where a centimetre of cord is thinner than a pixel, the bale keeps steady lines
      });
      hayT.repeat.set(3, 1);
      const endT = cvTex(256, 256, (g, w) => { const R = w / 2; g.fillStyle = '#a3863c'; g.fillRect(0, 0, w, w); for (let i = 0; i < 4200; i++) { const r = 3 + Math.sqrt(Math.random()) * R * 1.02, a = Math.random() * 6.283, da = (5 + Math.random() * 16) / r; g.strokeStyle = straw[i % 6]; g.globalAlpha = 0.4 + Math.random() * 0.45; g.lineWidth = 0.7 + Math.random() * 1.1; g.beginPath(); g.arc(R, R, r, a, a + da); g.stroke(); } g.globalAlpha = 0.5; g.fillStyle = '#6e5a26'; g.beginPath(); g.arc(R, R, 5, 0, 7); g.fill(); g.globalAlpha = 1; });
      const HP = hayParts(), im = inst(HP.hay, new THREE.MeshStandardMaterial({ map: hayT, roughness: 1 }), world.props.hay, tint);
      twin(im, HP.end, new THREE.MeshStandardMaterial({ map: endT, roughness: 1 })); twin(im, HP.twine, std(null, { color: 0x5e4e2c, roughness: 1 }), false);
    } else {
      const hayT = cvTex(128, 128, (g, w, h) => { g.fillStyle = '#b39445'; g.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { g.strokeStyle = ['#d8bf6a', '#8f7430', '#c9ad55', '#a58a3c'][i & 3]; g.globalAlpha = 0.6; g.beginPath(); const x = Math.random() * w, y = Math.random() * h; g.moveTo(x, y); g.lineTo(x + 14 + Math.random() * 12, y + (Math.random() - 0.5) * 3); g.stroke(); } });
      hayT.repeat.set(3, 1);
      inst(new THREE.CylinderGeometry(0.76, 0.76, 1.32, 18).rotateZ(Math.PI / 2).translate(0, 0.74, 0), new THREE.MeshStandardMaterial({ map: hayT, roughness: 1 }), world.props.hay, tint);
    }
  }
  {
    const parts = [];
    for (let k = 0; k < 4; k++) for (let i = 0; i < 9 - k; i++) parts.push(new THREE.CylinderGeometry(0.115, 0.115, 0.74 + ((i * 7 + k * 3) % 5) * 0.012, 7).rotateX(Math.PI / 2).translate(-1.0 + i * 0.245 + k * 0.122, 0.12 + k * 0.212, ((i * 5 + k) % 3) * 0.015));
    for (const s of [-1, 1]) parts.push(B(0.07, 1.15, 0.07, s * 1.14, 0.57, 0));
    if (hdOn) { const WP = woodpileParts(); twin(inst(WP.bark, barkS(0xd0c8bc), world.props.woodpile), WP.cut, cutM); }
    else inst(mg(parts), std(T.bark, { color: 0x9a8468, roughness: 1 }), world.props.woodpile);
  }
  {
    // fences: three rails per segment, following the ground, and a post wherever a segment ends — one shared post where
    // two segments meet, so no run ever stops with its rails hanging in the air
    const posts = [];
    const post = (x, z, yaw) => { for (const p of posts) if (Math.abs(p.x - x) < 0.25 && Math.abs(p.z - z) < 0.25) return; posts.push({ x, y: world.heightAt(x, z), z, yaw }); };
    const rails = world.props.fence.map((f) => {
      const ex = (Math.cos(f.yaw) * f.len) / 2, ez = (-Math.sin(f.yaw) * f.len) / 2, ya = world.heightAt(f.x - ex, f.z - ez), yb = world.heightAt(f.x + ex, f.z + ez);
      post(f.x - ex, f.z - ez, f.yaw); post(f.x + ex, f.z + ez, f.yaw);
      return { x: f.x, y: (ya + yb) / 2, z: f.z, yaw: f.yaw, len: f.len, pitch: Math.atan2(yb - ya, f.len) };
    });
    inst(mg([B(2.62, 0.1, 0.045, 0, 0.34, 0.03).rotateZ(0.012), B(2.62, 0.1, 0.045, 0, 0.67, -0.03).rotateZ(-0.01), B(2.62, 0.1, 0.045, 0, 1.0, 0.03)]), woodGrey, rails, (it) => { d.scale.set(it.len / 2.6, 1, 1); d.rotation.set(0, it.yaw, it.pitch); });
    inst(hdOn ? fencePostGeo() : B(0.11, 1.55, 0.11, 0, 0.525, 0), woodGrey, posts);
  }
  {
    const parts = [B(0.08, 0.06, 1.78, -0.32, 0.03, 0), B(0.08, 0.06, 1.78, 0.32, 0.03, 0)];
    for (let i = 0; i < 7; i++) parts.push(B(0.86, 0.03, 0.2, 0, 0.075, -0.75 + i * 0.25).rotateY(((i * 37) % 7 - 3) * 0.008));
    inst(mg(parts), woodMud, world.props.duck, null, false);
  }
  // telegraph line
  {
    const ok = world.props.telepole.filter((p) => !p.broken), bad = world.props.telepole.filter((p) => p.broken);
    const parts = [new THREE.CylinderGeometry(0.1, 0.15, 7.6, 8).translate(0, 3.8, 0), B(1.9, 0.1, 0.1, 0, 7.05, 0), B(1.4, 0.09, 0.09, 0, 6.45, 0), B(0.06, 0.06, 0.9, 0, 0, 0).rotateX(Math.PI / 2).rotateZ(0.8).translate(0.3, 6.75, 0.07)];
    for (const x of [-0.85, 0.85, -0.6, 0.6]) parts.push(new THREE.CylinderGeometry(0.035, 0.045, 0.14, 6).translate(x, Math.abs(x) > 0.7 ? 7.17 : 6.56, 0));
    const lean = (it) => d.rotation.set(it.lean, it.yaw, it.lean * 0.6);
    inst(mg(parts), std(T.bark, { color: 0x5a4e42, roughness: 1 }), ok, lean);
    inst(mg([new THREE.CylinderGeometry(0.12, 0.15, 1, 8).translate(0, 0.5, 0), new THREE.ConeGeometry(0.12, 0.25, 5).translate(0.03, 1.1, 0)]), std(T.bark, { color: 0x4a4038, roughness: 1 }), bad, (it) => { lean(it); d.scale.set(1, it.h, 1); });
    const P = [];
    for (let i = 0; i + 1 < ok.length; i++) {
      const a = ok[i], b = ok[i + 1]; if (b.i !== a.i + 1) continue;
      for (const s of [-0.85, 0.85]) for (let k = 0; k < 10; k++) for (const t of [k / 10, (k + 1) / 10]) P.push(lerp(a.x + Math.cos(a.yaw) * s, b.x + Math.cos(b.yaw) * s, t), lerp(a.y, b.y, t) + 7.2 - Math.sin(t * Math.PI) * 0.9, lerp(a.z - Math.sin(a.yaw) * s, b.z - Math.sin(b.yaw) * s, t));
    }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    group.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x15171a })));
  }
  // knocked-out vehicles
  {
    const G = tankGeometry(), tk = world.props.wreck.filter((w) => w.type === 'tank'), tr = world.props.wreck.filter((w) => w.type === 'truck');
    const base = tk.map((w) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(w.tilt, w.yaw, w.tilt * 0.6, 'YXZ')).setPosition(w.x, w.y, w.z));
    const tur = base.map((m, i) => m.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.03, 0.7 + i * 1.3, 0.07, 'YXZ')).setPosition(0.05, 1.4, -0.25)));
    const gun = tur.map((m, i) => m.clone().multiply(new THREE.Matrix4().makeRotationX(-0.1 - (i % 3) * 0.05).setPosition(0, 0.42, -1.55)));
    const wm = std(T.metal, { color: 0x2e2824, roughness: 1, metalness: 0.15 }); wm.map = T.camo1.map; wm.normalMap = T.camo1.normalMap; wm.color.set(0x4a403a);
    for (const k of ['hull', 'discs']) instM(G[k], wm, base); instM(G.tracks, rust, base); instM(G.dark, burnt, base, false);
    for (const k of ['turret']) instM(G[k], wm, tur); instM(G.tDark, burnt, tur, false); instM(G.gun, wm, gun);
    const TP = (hdOn ? truckPartsHD : truckParts)(true), tb = tr.map((w) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(w.tilt, w.yaw, w.tilt * 1.6 + 0.04, 'YXZ')).setPosition(w.x, w.y - 0.1, w.z));
    instM(TP.paint, rust, tb); instM(TP.wood, burnt, tb); instM(TP.dark, burnt, tb, false);
  }
  // motor pool and gun line
  {
    const TP = (hdOn ? truckPartsHD : truckParts)(false), list = world.props.truck, col = (it, i, im) => { c.set(it.team ? 0x6a5c44 : 0x4c5640); if (hdOn) c.multiplyScalar(1.18); im.setColorAt(i, c); };
    const white = hdPaint(std(T.paint, { roughness: 0.75, metalness: 0.15 }));
    inst(TP.paint, white, list, col); inst(TP.dark, tyre, list); inst(TP.wood, std(T.planks, { color: 0x6f6650 }), list); inst(TP.glass, M.glass, list, null, false); if (TP.steel) inst(TP.steel, steelM, list, null, false);
    const tarp = std(T.fabric, { color: 0xffffff, side: THREE.DoubleSide, roughness: 1 }); if (hdOn) applySet(tarp, 1.2, ['linen', 0.5, 0xffffff, { ns: 0.7 }], Math.min(8, gfx.maxAniso || 4));
    inst(TP.canvas, tarp, list, (it, i, im) => { c.set(it.team ? 0x74684e : 0x555e44); if (hdOn) c.multiplyScalar(1.3); im.setColorAt(i, c); });
    const HP = (hdOn ? howitzerPartsHD : howitzerParts)(), hl = world.props.howitzer;
    inst(HP.paint, white, hl, col); inst(HP.dark, tyre, hl); inst(HP.steel, steelM, hl, null, false);
    const CP = cartParts(); inst(CP.wood, woodGrey, world.props.cart); inst(CP.dark, steelM, world.props.cart);
    // ammunition boxes, shells, tyres
    const boxes = [], shells = [], tyres = [];
    for (const a of world.props.ammo) {
      // two boxes side by side and a third on top: laid out in the stack's own frame (in world axes two boxes that stand
      // lengthways along z ran into each other)
      const cs = Math.cos(a.yaw), sn = Math.sin(a.yaw);
      for (let i = 0; i < a.n; i++) { const lx = i === 2 ? 0.1 : 0, lz = i === 1 ? 0.52 : i === 2 ? 0.26 : 0; boxes.push(TRS(a.x + lx * cs + lz * sn, a.y + 0.16 + (i === 2 ? 0.32 : 0), a.z - lx * sn + lz * cs, 0, a.yaw + (i - 1) * 0.12, 0)); }
      if (a.n > 1) for (let i = 0; i < 3; i++) shells.push(TRS(a.x + Math.cos(a.yaw) * (0.75 + i * 0.16), a.y, a.z - Math.sin(a.yaw) * (0.75 + i * 0.16) + 0.2, 0, 0, 0));
    }
    for (const t of world.props.tire) for (let i = 0; i < t.n; i++) tyres.push(TRS(t.x + (i % 2) * 0.05, t.y + 0.15 + i * 0.3, t.z, 0, i * 0.7, 0));
    if (hdOn) {      // modelled boxes, complete rounds and tyres (hd/camp.js)
      const AB = ammoBoxParts(), RP = roundParts();
      instM(AB.paint, olive, boxes); instM(AB.steel, steelM, boxes, false); instM(AB.rope, std(null, { color: 0x9a8a66, roughness: 1 }), boxes, false);
      instM(RP.brass, std(null, { color: 0xb08a3c, metalness: 0.9, roughness: 0.35 }), shells, false); instM(RP.shell, std(null, { color: 0x4c5438, roughness: 0.6, metalness: 0.2 }), shells, false);
      instM(tyreGeo(), tyre, tyres);
    } else {
      instM(mg([B(0.82, 0.3, 0.42), B(0.84, 0.035, 0.44, 0, 0.1, 0), B(0.03, 0.12, 0.16, 0.425, 0, 0), B(0.03, 0.12, 0.16, -0.425, 0, 0), B(0.1, 0.05, 0.02, 0.2, 0.02, 0.215), B(0.1, 0.05, 0.02, -0.2, 0.02, 0.215)]), olive, boxes);
      instM(mg([new THREE.CylinderGeometry(0.055, 0.058, 0.36, 10).translate(0, 0.18, 0), new THREE.ConeGeometry(0.055, 0.17, 10).translate(0, 0.445, 0)]), std(null, { color: 0xb08a3c, metalness: 0.9, roughness: 0.35 }), shells, false);
      instM(new THREE.TorusGeometry(0.4, 0.15, 8, 18).rotateX(Math.PI / 2), tyre, tyres);
    }
  }
  // camouflage nets over the tank pads
  if (world.props.net.length) {
    const netT = cvTex(256, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      for (let i = 0; i < 420; i++) { g.fillStyle = ['#4a5632', '#5d6a3c', '#3a4428', '#6b6243', '#2f3822'][i % 5]; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 6 + Math.random() * 16, 4 + Math.random() * 9, Math.random() * 3, 0, 6.3); g.fill(); }
      g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 150; i++) { g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 3 + Math.random() * 8, 2 + Math.random() * 6, Math.random() * 3, 0, 6.3); g.fill(); }
    });
    netT.repeat.set(3, 4);
    const nm = new THREE.MeshStandardMaterial({ map: netT, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 }), poles = [];
    for (const n of world.props.net) {
      const g = new THREE.PlaneGeometry(n.w, n.l, 10, 12).rotateX(-Math.PI / 2), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const u = p.getX(i) / n.w + 0.5, v = p.getZ(i) / n.l + 0.5; p.setY(i, n.h - 0.55 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI) - 1.3 * Math.pow(Math.abs(u - 0.5) * 2, 6) + Math.sin(u * 13 + v * 9) * 0.05); }
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, nm); m.position.set(n.x, n.y, n.z); m.rotation.y = n.yaw; m.castShadow = true; m.receiveShadow = true; group.add(m);
      for (const sx of [-1, 1]) for (const sz of [-1, 0, 1]) { const lx = sx * (n.w / 2 - 0.5), lz = sz * (n.l / 2 - 0.3), cy = Math.cos(n.yaw), sy = Math.sin(n.yaw); poles.push(TRS(n.x + lx * cy + lz * sy, n.y, n.z - lx * sy + lz * cy, 0, 0, 0)); }
    }
    instM(new THREE.CylinderGeometry(0.045, 0.055, 4.1, 6).translate(0, 2.05, 0), std(T.bark, { color: 0x6a5c4a }), poles);
  }
  // radio masts and road signs
  {
    const parts = [], h = 19;
    for (let i = 0; i < 3; i++) { const a = i * 2.094, x = Math.cos(a) * 0.36, z = Math.sin(a) * 0.36; parts.push(new THREE.CylinderGeometry(0.035, 0.035, h, 5).translate(x, h / 2, z)); for (let y = 0.8; y < h; y += 1.5) { const b = a + 2.094, x2 = Math.cos(b) * 0.36, z2 = Math.sin(b) * 0.36; parts.push(B(0.03, 0.03, 0.63, 0, 0, 0).rotateY(-Math.atan2(z2 - z, x2 - x) + Math.PI / 2).translate((x + x2) / 2, y, (z + z2) / 2)); parts.push(B(0.025, 0.025, 1.63, 0, 0, 0).rotateX(1.18).rotateY(-Math.atan2(z2 - z, x2 - x) + Math.PI / 2).translate((x + x2) / 2, y + 0.75, (z + z2) / 2)); } }
    parts.push(new THREE.CylinderGeometry(0.012, 0.02, 4, 5).translate(0, h + 2, 0), B(1.2, 0.04, 0.04, 0, h - 0.6, 0), B(0.04, 0.04, 1.2, 0, h - 1.4, 0));
    inst(mg(parts), M.metalDark, world.props.mast, null, false);
    const board = (txt, flip) => cvTex(256, 64, (g, w, hh) => { g.fillStyle = '#d9d2bd'; g.fillRect(0, 0, w, hh); g.fillStyle = '#1d1c19'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, w / 2, hh / 2 + 2); g.strokeStyle = '#1d1c19'; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, hh - 6); });
    const signs = world.props.sign, bm1 = new THREE.MeshStandardMaterial({ map: board('前线  FRONT ▶'), roughness: 0.9 }), bm2 = new THREE.MeshStandardMaterial({ map: board('◀ 补给  DEPOT'), roughness: 0.9 });
    for (const t of [bm1.map, bm2.map]) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    inst(B(0.1, 2.3, 0.1, 0, 1.15, 0), woodGrey, signs);
    inst(B(1.15, 0.28, 0.035, 0.35, 2.0, 0.07), bm1, signs, null, false); inst(B(1.15, 0.28, 0.035, -0.3, 1.64, 0.07), bm2, signs, null, false);
  }

  if (lampPosts.length) { const lp = lampPostParts(), lm = lampPostMaterials(M); for (const k in lp) inst(lp[k], lm[k], lampPosts, null, k === 'iron'); }

  // ---- trees
  const pine = pineGeo(rnd), broad = broadleafGeo(rnd);
  const barkM = std(T.bark, { roughness: 1 });
  const branchT = (() => {      // one spruce bough: stem along U, twigs to both sides, needles on every twig
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const g = cv.getContext('2d'); g.lineCap = 'round';
    const needle = (x, y, a, l, w) => { g.strokeStyle = ['#2c4a24', '#39602c', '#24401f', '#466e33', '#1d3319'][(Math.random() * 5) | 0]; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); };
    const twig = (x0, y0, a, len) => { for (let d = 0; d < len; d += 2.2) { const x = x0 + Math.cos(a) * d, y = y0 + Math.sin(a) * d, nl = 7 * (1 - (d / len) * 0.5); for (const s of [-1, 1]) needle(x, y, a + s * (0.9 + Math.random() * 0.4), nl * (0.7 + Math.random() * 0.6), 1.6); } g.strokeStyle = '#3a2c1c'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(a) * len, y0 + Math.sin(a) * len); g.stroke(); };
    for (let x = 6; x < 236; x += 9) { const k = 1 - x / 256, l = 12 + 46 * Math.sin(Math.min(1, (x / 256) * 1.5 + 0.1) * Math.PI * 0.62) * (0.55 + k * 0.6); for (const s of [-1, 1]) twig(x, 64, s * (0.95 - k * 0.25) , l * (0.8 + Math.random() * 0.35)); }
    twig(0, 64, 0, 250);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  })();
  const pineM = foliagePatch(new THREE.MeshStandardMaterial({ map: branchT, alphaTest: 0.36, side: THREE.DoubleSide, vertexColors: true, roughness: 0.92 }), uTime);
  const leafM = foliagePatch(new THREE.MeshStandardMaterial({ map: T.leaves, alphaTest: 0.45, side: THREE.DoubleSide, vertexColors: true, roughness: 0.9, color: 0xb9cc94 }), uTime);
  const sh = gfx.q.treeShadows;
  const treeLods = [];
  for (const [type, geo, fol] of [[0, pine, pineM], [1, broad, leafM]]) {
    const list = world.trees.filter((t) => t.type === type);
    if (type === 1 && hdOn && list.length) {      // grown trees with scanned leaves and bark, near and far versions (hd/trees.js)
      const tree = hdBroadleaf(), aniso = Math.min(8, gfx.maxAniso || 4), barkHD = std(T.bark, { roughness: 1 }); applySet(barkHD, 1, ['bark', 1.0, 0xd8d2c8, { ns: 1.2 }], aniso);
      treeLods.push(lodInstances(group, list, [{ hi: tree.hi.trunk, lo: tree.lo.trunk, far: tree.far.trunk, mat: barkHD, shadow: sh }, { hi: tree.hi.foliage, lo: tree.lo.foliage, far: tree.far.foliage, mat: leafMaterial(uTime, T.leaves, aniso), shadow: sh, tint: true }],
        (it, i, o, col) => { o.scale.set(it.s, it.s * (0.9 + ((i * 7) % 5) * 0.05), it.s); col.setHSL(0.26 + ((i * 13) % 7) * 0.008, 0.3, 0.6 + ((i * 5) % 9) * 0.022); }, { mid: gfx.q.shadowRange + 20 }));
      continue;
    }
    if (type === 0 && hdOn && list.length) {      // conifers: scanned bark and boughs; beyond the shadow range only the upright cards, and no shadow
      const aniso = Math.min(8, gfx.maxAniso || 4), barkP = std(T.bark, { roughness: 1 }), trunk = pineTrunk(); applySet(barkP, 1, ['bark_pine', 1.0, 0xd6cec2, { ns: 1.2 }], aniso);
      treeLods.push(lodInstances(group, list, [{ hi: trunk, lo: trunk, far: geo.trunk, mat: barkP, shadow: sh }, { hi: geo.foliage, lo: geo.foliage, far: pineFar(geo.foliage), mat: leafMaterial(uTime, branchT, aniso, { name: 'bough', alphaTest: 0.3, boost: 0.3, env: 0.06 }), shadow: sh, tint: true }],
        (it, i, o, col) => { o.scale.set(it.s, it.s * (0.9 + ((i * 7) % 5) * 0.05), it.s); col.setHSL(0.27 + ((i * 13) % 7) * 0.006, 0.3, 0.62 + ((i * 5) % 9) * 0.02); }, { range: 0, maxNear: 1, mid: gfx.q.shadowRange + 20 }));
      continue;
    }
    const place = (it, i, im) => { d.scale.set(it.s, it.s * (0.9 + ((i * 7) % 5) * 0.05), it.s); if (im.material !== barkM) { c.setHSL(0.27 + ((i * 13) % 7) * 0.006, 0.25, 0.42 + ((i * 5) % 9) * 0.02); im.setColorAt(i, c); } };
    inst(geo.trunk, barkM, list, place, sh);
    inst(geo.foliage, fol, list, place, sh);
  }

  // ---- rocks
  const rockM = std(T.rock, { roughness: 0.94 });
  for (let v = 0; v < 4; v++) {
    inst(rockGeo(300 + v * 17), rockM, world.rocks.filter((r) => r.v === v), (it, i, im) => { d.scale.set(it.r, it.r * it.sy, it.r); d.rotation.set(0, it.yaw, 0); c.setScalar(0.8 + rnd() * 0.3); im.setColorAt(i, c); });
  }

  // ---- the edge of the map: no mountains, just woods. Beyond the real trees of the belt stand three rings of painted treeline.
  if (world.map !== 'bund') {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; const g = cv.getContext('2d');
    for (let i = 0; i < 150; i++) {
      const x = Math.random() * 1024, h = 90 + Math.random() * 150, w = 26 + Math.random() * 30, sh = 0.5 + Math.random() * 0.5;
      g.fillStyle = `rgb(${(22 * sh) | 0}, ${(44 * sh + 8) | 0}, ${(20 * sh) | 0})`;
      for (const dx of [0, -1024, 1024]) { g.beginPath(); if (i % 3) { g.moveTo(x + dx, 256 - h); g.lineTo(x + dx + w * 0.5, 256); g.lineTo(x + dx - w * 0.5, 256); } else g.ellipse(x + dx, 256 - h * 0.62, w * 0.75, h * 0.42, 0, 0, 6.3); g.fill(); if (!(i % 3)) g.fillRect(x + dx - 3, 256 - h * 0.6, 6, h * 0.6); }
    }
    g.fillStyle = '#122212'; g.fillRect(0, 196, 1024, 60);
    const tl = new THREE.CanvasTexture(cv); tl.colorSpace = THREE.SRGBColorSpace; tl.wrapS = THREE.RepeatWrapping; tl.anisotropy = 4;
    const { HW, HD } = WORLD, parts = [];
    [[46, 24, 0], [84, 30, 0.37], [140, 40, 0.71]].forEach(([dOut, h, uo]) => {
      const X = HW + dOut, Z = HD + dOut;
      for (const [ax, az, bx, bz] of [[-X, -Z, X, -Z], [X, -Z, X, Z], [X, Z, -X, Z], [-X, Z, -X, -Z]]) {
        const len = Math.hypot(bx - ax, bz - az), n = Math.ceil(len / 30);
        for (let i = 0; i < n; i++) {
          const t0 = i / n, t1 = (i + 1) / n, x0 = lerp(ax, bx, t0), z0 = lerp(az, bz, t0), x1 = lerp(ax, bx, t1), z1 = lerp(az, bz, t1), y0 = rawHeight(x0, z0) - 3, y1 = rawHeight(x1, z1) - 3;
          const pg = new THREE.BufferGeometry(), u0 = uo + (t0 * len) / 96, u1 = uo + (t1 * len) / 96;
          pg.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0, z0, x1, y1, z1, x1, y1 + h, z1, x0, y0 + h, z0], 3));
          pg.setAttribute('uv', new THREE.Float32BufferAttribute([u0, 0, u1, 0, u1, 1, u0, 1], 2)); pg.setIndex([0, 1, 2, 0, 2, 3]); parts.push(pg);
        }
      }
    });
    const m = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshBasicMaterial({ map: tl, alphaTest: 0.5, side: THREE.DoubleSide, color: 0xc8d2c0 }));
    m.frustumCulled = false; group.add(m); unlit.push(m.material);
  }

  // name boards of the supply depots, on posts over the blast wall behind the tank bays (readable from the camp and from the bays)
  for (const it of world.props.depot || []) {
    const tex = cvTex(512, 152, (g, w, h) => {
      g.fillStyle = '#20261c'; g.fillRect(0, 0, w, h);
      g.fillStyle = TEAMS[it.team].color; g.fillRect(0, 0, w, 12); g.fillRect(0, h - 12, w, 12);
      g.fillStyle = '#cfc8b0'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = 'bold 74px "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Noto Sans SC", sans-serif'; g.fillText('补给站', w / 2, 62);
      g.font = 'bold 25px sans-serif'; g.fillText('TANK  DEPOT', w / 2, 116);
    });
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    const holder = new THREE.Group(), face = new THREE.MeshStandardMaterial({ map: tex, color: 0xa4a4a4, roughness: 0.85 });
    holder.position.set(it.x, it.y, it.z); holder.rotation.y = it.yaw;
    const frame = new THREE.Mesh(mg([B(3.5, 1.08, 0.05, 0, 2.66, 0), B(0.1, 1.5, 0.1, -1.45, 2.42, 0), B(0.1, 1.5, 0.1, 1.45, 2.42, 0)]), steelM);
    frame.castShadow = true; holder.add(frame);
    for (const back of [0, 1]) { const f = new THREE.Mesh(new THREE.PlaneGeometry(3.36, 0.96), face); f.position.set(0, 2.66, back ? 0.03 : -0.03); f.rotation.y = back ? 0 : Math.PI; holder.add(f); }
    group.add(holder);
  }

  // ---- flooded shell craters: murky standing water that mirrors the sky
  const waterN = T.rock.normalMap.clone(); waterN.needsUpdate = true; waterN.repeat.set(0.6, 0.6);
  const waterM = new THREE.MeshStandardMaterial({ color: 0x1c1d15, roughness: 0.04, metalness: 0.0, envMapIntensity: 2.4, normalMap: waterN, normalScale: new THREE.Vector2(0.05, 0.05), transparent: true, opacity: 0.9 });
  {
    const pools = world.craters.filter((k, i) => k.r > 3.1 && i % 5 !== 0);
    const im = inst(new THREE.CircleGeometry(1, 26).rotateX(-Math.PI / 2), waterM, pools, (it) => { d.position.y = world.heightAt(it.x, it.z) + it.dep * 0.4; d.scale.set(it.r * 0.64, 1, it.r * 0.64); d.rotation.set(0, 0, 0); }, false);
    if (im) im.renderOrder = 1;
  }

  // ---- base flags
  for (const b of world.bases) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 152;
    const g = cv.getContext('2d'), col = TEAMS[b.team].color;
    g.fillStyle = '#11161a'; g.fillRect(0, 0, 256, 152); g.fillStyle = col; g.fillRect(0, 0, 256, 40); g.fillRect(0, 112, 256, 40);
    g.strokeStyle = col; g.lineWidth = 9; g.beginPath();
    if (b.team === 0) { g.moveTo(128, 50); g.lineTo(156, 62); g.lineTo(156, 84); g.lineTo(128, 102); g.lineTo(100, 84); g.lineTo(100, 62); g.closePath(); }
    else { g.moveTo(98, 100); g.lineTo(128, 52); g.lineTo(158, 100); }
    g.stroke();
    const ft = new THREE.CanvasTexture(cv); ft.colorSpace = THREE.SRGBColorSpace;
    const fm = new THREE.MeshStandardMaterial({ map: ft, side: THREE.DoubleSide, roughness: 0.8 });
    fm.onBeforeCompile = (s) => {
      s.uniforms.uTime = uTime;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
float fw = transformed.x / 3.4;
transformed.z += sin(transformed.x * 2.1 - uTime * 4.6 + transformed.y) * 0.22 * fw;
transformed.y += sin(transformed.x * 1.3 - uTime * 3.1) * 0.08 * fw - fw * fw * 0.25;`);
    };
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2, 18, 6).translate(1.7, 0, 0), fm);
    flag.position.set(b.flag.x, b.flag.y - 1.2, b.flag.z); flag.rotation.y = 0.6;
    flag.castShadow = true;
    group.add(flag);
  }

  // ---- windmill sails
  const sails = [];
  for (const m of world.mills || []) {
    const parts = [];
    for (let i = 0; i < 4; i++) {
      const arm = [new THREE.BoxGeometry(0.16, m.r, 0.16).translate(0, m.r / 2, 0), new THREE.BoxGeometry(1.5, m.r * 0.78, 0.05).translate(0.78, m.r * 0.57, 0)];
      for (let k = 0; k < 6; k++) arm.push(new THREE.BoxGeometry(1.5, 0.05, 0.08).translate(0.78, m.r * (0.2 + 0.13 * k), 0.03));
      for (const g of arm) { g.rotateZ((i * Math.PI) / 2); parts.push(g); }
    }
    parts.push(new THREE.CylinderGeometry(0.3, 0.3, 1.6, 8).rotateX(Math.PI / 2).translate(0, 0, -0.5));
    const mesh = new THREE.Mesh(mg(parts), M.woodDark); mesh.castShadow = true;
    const holder = new THREE.Group(); holder.position.set(m.x, m.y, m.z); holder.rotation.y = m.yaw; mesh.position.z = 3.0; holder.add(mesh); group.add(holder);
    sails.push(mesh);
  }

  return {
    group,
    update(time) { uTime.value = time; for (const l of treeLods) l.update(gfx.camera, time); waterN.offset.set(time * 0.012, time * 0.007); for (const s of sails) s.rotation.z = time * 0.35; },
    /** n: 0 = day, 1 = night. Lamps and lit rooms switch on through dusk. */
    mats: M, hdReady,
    setNight(n, tint) { if (hdWin) hdWin.setNight(n); M.lampN.emissiveIntensity = 9 * n; M.curtain.emissiveIntensity = 2.6 * n; M.winLit.emissiveIntensity = 2.4 * n; if (tint) for (const m of unlit) { m.color.setHex(0xc8d2c0); m.color.r *= tint.x; m.color.g *= tint.y; m.color.b *= tint.z; } },
  };
}
