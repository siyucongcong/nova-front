// Real windows for the big fronts. The world generator hangs a flat dark box on the wall for every window (material
// winDark / winLit); here each of those boxes becomes a stone surround, a painted casement with a transom and glazing
// bars, and a pane of glass that reflects the sky and shows a room behind it (interior mapping: the room is ray-traced
// in the pane's shader, so it has depth and parallax without any geometry). Rooms marked lit glow after dark.
// One instanced mesh per window size and part; nothing here collides or casts shadows.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '/shared/util.js';

const SURROUND = 0.1;                         // how far the stone surround stands off the wall: the glass sits this deep
// casement paint by building kind: [r, g, b] in sRGB
const PAINT = { bank: [0.16, 0.13, 0.1], customs: [0.13, 0.15, 0.14], club: [0.2, 0.17, 0.13], hotel: [0.82, 0.8, 0.74], deco: [0.12, 0.12, 0.11], block: [0.17, 0.2, 0.18], shop: [0.26, 0.12, 0.09], lilong: [0.21, 0.13, 0.1] };

function box(sx, sy, sz, x, y, z, ts = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  if (ts) { const uv = g.attributes.uv, dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]]; for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, (uv.getX(k) * dims[f][0]) / ts + x * 0.37, (uv.getY(k) * dims[f][1]) / ts + y * 0.37); } }
  return g.translate(x, y, z);
}
const strip = (list) => mergeGeometries(list.map((g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; }));

// parts of one window, local space: x right, y up, z out of the wall, origin at the centre of the opening on the wall face
function windowParts(W, H, tsStone) {
  const hw = W / 2, hh = H / 2, S = SURROUND, sw = 0.11;
  // stone: two jambs and a lintel (the sill and any pediment come from the generator)
  const stone = strip([box(sw, H, S, -hw - sw / 2 + 0.01, 0, S / 2, tsStone), box(sw, H, S, hw + sw / 2 - 0.01, 0, S / 2, tsStone), box(W + sw * 2 - 0.02, 0.1, S, 0, hh + 0.045, S / 2, tsStone)]);
  // casement: outer frame, a centre mullion (two for a wide opening), a transom on a tall one, thin glazing bars
  const f = 0.055, d = 0.05, z = 0.045, fr = [];
  fr.push(box(W, f, d, 0, hh - f / 2, z), box(W, f, d, 0, -hh + f / 2, z), box(f, H - f * 2, d, -hw + f / 2, 0, z), box(f, H - f * 2, d, hw - f / 2, 0, z));
  const leaves = W > 1.45 ? 3 : 2, tall = H > 1.72, ty = tall ? -hh + H * 0.7 : hh - f;
  for (let i = 1; i < leaves; i++) fr.push(box(0.05, H - f * 2, d, -hw + (W * i) / leaves, 0, z));
  if (tall) fr.push(box(W - f * 2, 0.05, d, 0, ty, z + 0.004));
  const bar = 0.022, lowH = ty - (-hh + f), rows = Math.max(2, Math.round(lowH / 0.52));
  for (let r = 1; r < rows; r++) fr.push(box(W - f * 2, bar, 0.02, 0, -hh + f + (lowH * r) / rows, z - 0.012));
  if (tall && leaves === 2) for (const s of [-1, 1]) fr.push(box(bar, hh - f - ty, 0.02, (s * W) / 4, (ty + hh - f) / 2, z - 0.012));
  // handles: a small bronze stay on each leaf of the lower lights
  const glass = new THREE.PlaneGeometry(W - f * 1.2, H - f * 1.2).translate(0, 0, 0.022);
  return { stone, frame: strip(fr), glass };
}

function glassMaterial(uni) {
  // The pane sits 2 cm in front of the wall face. Far down a street that is less than the depth buffer can tell apart, and
  // wall and glass would flicker: the offset (in depth-buffer steps, so it grows with distance) always lets the glass win.
  const m = new THREE.MeshStandardMaterial({ color: 0x06090b, roughness: 0.06, metalness: 0, envMapIntensity: 2.6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWinNight = uni.night; sh.uniforms.uWinDay = uni.day;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 aWin;
varying vec3 vWinPos; varying vec3 vWinEye; varying vec4 vWin;`).replace('#include <begin_vertex>', `#include <begin_vertex>
{
  #ifdef USE_INSTANCING
    mat4 wm = modelMatrix * instanceMatrix;
  #else
    mat4 wm = modelMatrix;
  #endif
  vWinPos = position; vWin = aWin;
  vWinEye = transpose( mat3( wm ) ) * ( cameraPosition - wm[3].xyz );
}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uWinNight; uniform float uWinDay;
varying vec3 vWinPos; varying vec3 vWinEye; varying vec4 vWin;
float wHash( float n ) { return fract( sin( n * 91.3458 ) * 47453.5453 ); }
// what is seen through the pane: curtains or blinds close behind the glass, then the walls, floor and ceiling of a room
vec3 winRoom( out float glow ) {
  float W = vWin.x, H = vWin.y, seed = floor( vWin.z + 0.5 ), lit = step( 0.5, vWin.w );      // whole numbers: a varying is never exactly constant, and the hash would flicker
  vec3 ro = vec3( vWinPos.xy, 0.0 ), rd = normalize( ro - vWinEye );
  rd.z = min( rd.z, -0.04 );
  float h1 = wHash( seed ), h2 = wHash( seed + 1.7 ), h3 = wHash( seed + 3.1 ), h4 = wHash( seed + 5.3 );
  float RW = 0.5 * W + 0.7 + h1 * 1.6, yF = -0.5 * H - 0.85, yC = 0.5 * H + 0.45 + h2 * 0.3, D = 3.0 + h3 * 2.5;
  vec3 tm = vec3( ( ( rd.x > 0.0 ? RW : -RW ) - ro.x ) / rd.x, ( ( rd.y > 0.0 ? yC : yF ) - ro.y ) / rd.y, ( -D - ro.z ) / rd.z );
  float t = min( tm.x, min( tm.y, tm.z ) ); vec3 hp = ro + rd * t;
  vec3 wall = mix( mix( vec3( 0.62, 0.58, 0.48 ), vec3( 0.48, 0.56, 0.5 ), step( 0.5, h1 ) ), vec3( 0.6, 0.5, 0.44 ), step( 0.78, h2 ) );
  vec3 col;
  if ( tm.z <= tm.x && tm.z <= tm.y ) {                     // back wall: a dado, now and then a door or a framed picture
    col = wall * ( hp.y < yF + 1.0 ? 0.62 : 1.0 );
    vec2 q = vec2( hp.x - ( h3 - 0.5 ) * RW, hp.y - yF );
    if ( h4 > 0.45 && abs( q.x ) < 0.48 && q.y < 2.05 ) col = vec3( 0.2, 0.13, 0.08 ) * ( abs( q.x ) > 0.4 || q.y > 1.95 ? 0.6 : 1.0 );
    else if ( h4 < 0.3 && abs( q.x + 0.9 ) < 0.34 && abs( q.y - 1.55 ) < 0.26 ) col = vec3( 0.32, 0.3, 0.24 ) + 0.2 * wHash( floor( q.y * 9.0 ) + seed );
  } else if ( tm.y <= tm.x ) {
    if ( rd.y > 0.0 ) { col = vec3( 0.7, 0.68, 0.62 ); float r = length( hp.xz - vec2( 0.0, -D * 0.45 ) ); col += lit * smoothstep( 0.9, 0.0, r ) * 1.6; }
    else { col = vec3( 0.26, 0.17, 0.1 ) * ( 0.8 + 0.2 * step( 0.5, fract( hp.x * 1.4 ) ) ); }
  } else col = wall * 0.8;
  float depth = -hp.z;
  col *= mix( exp( -depth * 0.55 ) * 1.25 + 0.06, 0.55 + 0.45 * exp( -depth * 0.2 ), lit * uWinNight );      // daylight dies away from the window, a lamp fills the room
  // curtains hang 12 cm behind the glass: drawn back to the sides by day, some pulled across, some rooms have slatted blinds
  vec3 cp = ro + rd * ( -0.12 / rd.z ); float cx = abs( cp.x ) / ( 0.5 * W );
  float open = h2 < 0.2 ? 0.0 : 0.35 + 0.6 * h3;
  float fold = 0.72 + 0.28 * sin( cp.x * 46.0 + sin( cp.y * 3.0 ) * 1.5 );
  vec3 ccol = mix( vec3( 0.74, 0.72, 0.64 ), mix( vec3( 0.5, 0.2, 0.16 ), vec3( 0.3, 0.38, 0.3 ), step( 0.5, h4 ) ), step( 0.6, h1 ) ) * fold;
  float cur = step( open, cx ) * step( 0.12, h4 );
  float blind = step( h4, 0.12 ) * step( ( 0.2 + h3 * 0.6 ) * H - 0.5 * H, cp.y );          // a blind pulled part of the way down
  vec3 bcol = vec3( 0.66, 0.62, 0.5 ) * ( 0.55 + 0.45 * step( 0.35, fract( cp.y * 16.0 ) ) );
  float back = lit * uWinNight;                                                              // lamplight through the cloth
  col = mix( col, ccol * ( 0.5 + back * 0.9 ), cur );
  col = mix( col, bcol * ( 0.5 + back * 0.9 ), blind );
  glow = lit;
  return col;
}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  float glow; vec3 room = winRoom( glow );
  vec3 lamp = vec3( 1.0, 0.74, 0.46 ) * ( 0.85 + 0.3 * wHash( floor( vWin.z + 0.5 ) + 9.0 ) );
  totalEmissiveRadiance += room * ( uWinDay * 0.34 + 0.015 ) + room * lamp * glow * uWinNight * 1.9;
}`);
  };
  m.customProgramCacheKey = () => 'hd-window-glass';
  return m;
}

/**
 * @returns null when there is nothing to do, else { group, skip: Set of the world pieces these windows replace, setNight(n) }
 */
export function hdWindows(world, M, gfx, texSize) {
  if (!gfx || gfx.qualityName === 'low') return null;
  const wins = world.pieces.filter((p) => (p.m === 'winDark' || p.m === 'winLit') && p.k === 'box' && !p.yaw && !p.tilt && Math.min(p.sx, p.sz) < 0.09 && Math.max(p.sx, p.sz) > 0.6 && p.sy > 0.8);
  if (!wins.length) return null;
  // which way is out? the box sits on the wall face, so the wall is on one side of it: look for the solid piece behind
  const solids = world.pieces.filter((p) => p.k === 'box' && !p.yaw && !p.tilt && p.m !== 'winDark' && p.m !== 'winLit' && p.sx > 0.5 && p.sz > 0.5 && p.sy > 1.5);
  const inside = (x, y, z) => { for (const s of solids) if (Math.abs(x - s.x) < s.sx / 2 && Math.abs(y - s.y) < s.sy / 2 && Math.abs(z - s.z) < s.sz / 2) return true; return false; };
  const kindAt = (x, z) => { for (const b of world.buildings) if (Math.abs(x - b.x) < b.w / 2 + 1.2 && Math.abs(z - b.z) < b.d / 2 + 1.2) return b.kind; return 'block'; };
  const rnd = mulberry32(world.seed + 77), groups = new Map(), skip = new Set();
  for (const p of wins) {
    const alongX = p.sx > p.sz, t = alongX ? p.sz : p.sx, W = alongX ? p.sx : p.sz, H = p.sy, r = t / 2 + 0.12;
    const a = alongX ? inside(p.x, p.y, p.z - r) : inside(p.x - r, p.y, p.z), b = alongX ? inside(p.x, p.y, p.z + r) : inside(p.x + r, p.y, p.z);
    if (a === b) continue;                                 // free-standing or buried: leave the generator's box alone
    const out = a ? 1 : -1, key = W.toFixed(2) + 'x' + H.toFixed(2);
    let g = groups.get(key); if (!g) groups.set(key, (g = { W, H, list: [] }));
    g.list.push({ x: alongX ? p.x : p.x - out * (t / 2), y: p.y, z: alongX ? p.z - out * (t / 2) : p.z, yaw: alongX ? (out > 0 ? 0 : Math.PI) : (out > 0 ? Math.PI / 2 : -Math.PI / 2), lit: p.m === 'winLit' ? 1 : 0, seed: Math.floor(rnd() * 4000), kind: kindAt(p.x, p.z) });
    skip.add(p);
  }
  if (!skip.size) return null;
  const group = new THREE.Group(), uni = { night: { value: 0 }, day: { value: 1 } }, glassM = glassMaterial(uni);
  const paintM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.1 });
  const d = new THREE.Object3D(), c = new THREE.Color();
  for (const { W, H, list } of groups.values()) {
    const parts = windowParts(W, H, texSize.stoneTrim || 3.2), n = list.length;
    const stone = new THREE.InstancedMesh(parts.stone, M.stoneTrim, n), frame = new THREE.InstancedMesh(parts.frame, paintM, n), glass = new THREE.InstancedMesh(parts.glass, glassM, n);
    const aWin = new Float32Array(n * 4);
    list.forEach((it, i) => {
      d.position.set(it.x, it.y, it.z); d.rotation.set(0, it.yaw, 0); d.updateMatrix();
      stone.setMatrixAt(i, d.matrix); frame.setMatrixAt(i, d.matrix); glass.setMatrixAt(i, d.matrix);
      const k = PAINT[it.kind] || PAINT.block, v = 0.85 + ((it.seed % 16) / 16) * 0.3; frame.setColorAt(i, c.setRGB(k[0] * v, k[1] * v, k[2] * v, THREE.SRGBColorSpace));
      aWin.set([W, H, it.seed, it.lit], i * 4);
    });
    parts.glass.setAttribute('aWin', new THREE.InstancedBufferAttribute(aWin, 4));
    for (const m of [stone, frame, glass]) { m.castShadow = false; m.receiveShadow = true; m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); group.add(m); }
    frame.instanceColor.needsUpdate = true;
  }
  return { group, skip, count: skip.size, setNight(n) { uni.night.value = n; uni.day.value = 1 - n; } };
}
