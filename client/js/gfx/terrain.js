// Terrain meshes (1 m grid, chunked), far hills, and GPU-instanced grass that follows the camera.
import * as THREE from 'three';
import { WORLD, rawHeight } from '/shared/world.js';

const { HW, HD, NX, NZ } = WORLD;

// Shared GLSL: procedural ground blending in world space.
const GROUND_PARS = /* glsl */`
uniform sampler2D tGrass, tGrassN, tDirt, tDirtN, tRock, tRockN, tNoise;
varying float vMud; varying vec3 vWPos; varying vec3 vWNrm;
vec3 gDetailN; float gRough;`;
const GROUND_COLOR = /* glsl */`
{
  vec2 wuv = vWPos.xz;
  float macro = texture2D(tNoise, wuv * 0.0037).r, macro2 = texture2D(tNoise, wuv * 0.029 + 0.37).r;
  vec3 g1 = texture2D(tGrass, wuv * 0.23).rgb, g2 = texture2D(tGrass, wuv * 0.041 + 0.5).rgb;
  vec3 grassC = mix(g1, g2, 0.45) * mix(0.66, 1.2, macro);
  grassC = mix(grassC, grassC * vec3(1.42, 1.2, 0.72), smoothstep(0.5, 0.78, macro2) * 0.55);
  vec3 dirtC = mix(texture2D(tDirt, wuv * 0.21).rgb, texture2D(tDirt, wuv * 0.057 + 0.31).rgb, 0.5) * mix(0.72, 1.12, macro2);
  vec3 rockC = texture2D(tRock, wuv * 0.11).rgb * mix(0.8, 1.15, macro);
  float slope = 1.0 - normalize(vWNrm).y;
  float mudAmt = smoothstep(0.2, 0.58, vMud + (macro2 - 0.5) * 0.4 + (g1.g - 0.3) * 0.5);
  mudAmt = max(mudAmt, smoothstep(0.1, 0.3, slope));
  float rockAmt = smoothstep(0.26, 0.44, slope + (macro2 - 0.5) * 0.2) * (1.0 - smoothstep(0.15, 0.4, vMud));
  float wet = smoothstep(0.78, 1.0, vMud) * (1.0 - smoothstep(0.02, 0.12, slope));
  // standing water: puddles collect in churned, level ground
  float pud = smoothstep(0.63, 0.7, texture2D(tNoise, wuv * 0.047 + 0.13).r + (macro - 0.5) * 0.25) * smoothstep(0.3, 0.55, vMud) * (1.0 - smoothstep(0.012, 0.06, slope));
  wet = max(wet, pud);
  vec3 col = mix(grassC, dirtC, mudAmt);
  col = mix(col, rockC, rockAmt);
  col *= mix(1.0, mix(0.6, 0.4, pud), wet);
  diffuseColor.rgb = col;
  vec3 nG = texture2D(tGrassN, wuv * 0.23).xyz * 2.0 - 1.0, nD = texture2D(tDirtN, wuv * 0.21).xyz * 2.0 - 1.0, nR = texture2D(tRockN, wuv * 0.11).xyz * 2.0 - 1.0;
  gDetailN = mix(mix(nG * vec3(0.5, 0.5, 1.0), nD * vec3(0.8, 0.8, 1.0), mudAmt), nR * vec3(1.6, 1.6, 1.0), rockAmt);
  gDetailN.xy *= (1.0 - pud * 0.94) * mix(0.3, 1.0, 1.0 - smoothstep(25.0, 110.0, distance(vWPos, cameraPosition)));
  gRough = mix(mix(0.96, 0.9, mudAmt), mix(0.58, 0.07, pud), wet);
}`;
const GROUND_NORMAL = /* glsl */`
{
  vec3 nw = normalize(normalize(vWNrm) + vec3(gDetailN.x, 0.0, gDetailN.y) * 0.85);
  normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
}`;

function groundMaterial(tex) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tGrass: { value: tex.grass.map }, tGrassN: { value: tex.grass.normalMap }, tDirt: { value: tex.dirt.map }, tDirtN: { value: tex.dirt.normalMap }, tRock: { value: tex.rock.map }, tRockN: { value: tex.rock.normalMap }, tNoise: { value: tex.noise } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMud;\nvarying float vMud; varying vec3 vWPos; varying vec3 vWNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMud = aMud; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNrm = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GROUND_PARS)
      .replace('#include <map_fragment>', GROUND_COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', GROUND_NORMAL);
  };
  return m;
}

export function createTerrain(world, tex, gfx) {
  const group = new THREE.Group();
  const mat = groundMaterial(tex);
  const H = world.heights, M = world.mud;
  const hAt = (ix, iz) => H[Math.min(NZ - 1, Math.max(0, iz)) * NX + Math.min(NX - 1, Math.max(0, ix))];

  // ---- playable area: 64 m chunks at 1 m resolution
  const CH = 64;
  for (let cz = 0; cz < NZ - 1; cz += CH) for (let cx = 0; cx < NX - 1; cx += CH) {
    const w = Math.min(CH, NX - 1 - cx), d = Math.min(CH, NZ - 1 - cz), vw = w + 1, vd = d + 1;
    const pos = new Float32Array(vw * vd * 3), nrm = new Float32Array(vw * vd * 3), mud = new Float32Array(vw * vd);
    for (let j = 0, k = 0; j < vd; j++) for (let i = 0; i < vw; i++, k++) {
      const ix = cx + i, iz = cz + j;
      pos[k * 3] = ix - HW; pos[k * 3 + 1] = H[iz * NX + ix]; pos[k * 3 + 2] = iz - HD;
      const dx = hAt(ix + 1, iz) - hAt(ix - 1, iz), dz = hAt(ix, iz + 1) - hAt(ix, iz - 1), l = Math.hypot(dx, 2, dz);
      nrm[k * 3] = -dx / l; nrm[k * 3 + 1] = 2 / l; nrm[k * 3 + 2] = -dz / l;
      mud[k] = M[iz * NX + ix];
    }
    const idx = new Uint16Array(w * d * 6);
    for (let j = 0, k = 0; j < d; j++) for (let i = 0; i < w; i++) {
      const a = j * vw + i, b = a + 1, c = a + vw, e = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = e;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('aMud', new THREE.BufferAttribute(mud, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // ---- distant, non-playable hills (coarse) with a hole where the detailed terrain sits
  {
    const S = 24, R = 1560, n = Math.floor((R * 2) / S) + 1;
    const pos = new Float32Array(n * n * 3), nrm = new Float32Array(n * n * 3), mud = new Float32Array(n * n), idx = [];
    const hh = (x, z) => {
      // sink the coarse mesh where it overlaps the detailed terrain so it never pokes through trenches / craters
      const ex = Math.max(Math.abs(x) - HW, 0), ez = Math.max(Math.abs(z) - HD, 0), out = Math.hypot(ex, ez);
      if (world.farHeight) return world.farHeight(x, z) - (out <= 0 ? 2.4 : 0);     // a flat city: no blending needed, just sink the patch under the detailed ground
      return rawHeight(x, z) - (out <= 0 ? 2.4 : out < 40 ? 0.6 * (1 - out / 40) : 0);
    };
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
      const x = -R + i * S, z = -R + j * S;
      pos[k * 3] = x; pos[k * 3 + 1] = hh(x, z); pos[k * 3 + 2] = z;
      const dx = hh(x + 6, z) - hh(x - 6, z), dz = hh(x, z + 6) - hh(x, z - 6), l = Math.hypot(dx, 12, dz);
      nrm[k * 3] = -dx / l; nrm[k * 3 + 1] = 12 / l; nrm[k * 3 + 2] = -dz / l;
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const x0 = -R + i * S, z0 = -R + j * S;
      if (x0 > -HW + 1 && x0 + S < HW - 1 && z0 > -HD + 1 && z0 + S < HD - 1) continue; // fully under the detailed terrain
      const a = j * n + i, b = a + 1, c = a + n, e = c + 1;
      idx.push(a, c, b, b, c, e);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('aMud', new THREE.BufferAttribute(mud, 1));
    g.setIndex(idx);
    const far = new THREE.Mesh(g, mat);
    far.receiveShadow = false; far.frustumCulled = false;
    group.add(far);
  }

  // ---- height + mud lookup texture for the grass vertex shader
  const data = new Uint16Array(NX * NZ * 2);
  for (let i = 0; i < NX * NZ; i++) { data[i * 2] = THREE.DataUtils.toHalfFloat(H[i]); data[i * 2 + 1] = THREE.DataUtils.toHalfFloat(M[i]); }
  const heightTex = new THREE.DataTexture(data, NX, NZ, THREE.RGFormat, THREE.HalfFloatType);
  heightTex.magFilter = heightTex.minFilter = THREE.LinearFilter; heightTex.needsUpdate = true;

  // ---- grass
  let grass = null;
  const gu = { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, tHeight: { value: heightTex }, tNoise: { value: tex.noise } };
  if (gfx.q.grass > 0) {
    const TILE = gfx.q.grassRange, N = gfx.q.grass;
    // the Bund's lawns are mown: short, narrow, darker tufts instead of the village's field grass
    const lawn = !!world.bund, GH = lawn ? '0.3' : '1.0', GW = lawn ? '0.55' : '1.0', GC = lawn ? 'vec3(0.47, 0.5, 0.33)' : 'vec3(0.6, 0.57, 0.44)';
    const base = new THREE.BufferGeometry();
    const P = [], UV = [], I = [];
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI) / 3, cx = Math.cos(a) * 0.42, cz = Math.sin(a) * 0.42, o = k * 4;
      P.push(-cx, 0, -cz, cx, 0, cz, cx, 0.62, cz, -cx, 0.62, -cz);
      UV.push(0, 0, 1, 0, 1, 1, 0, 1);
      I.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    base.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); base.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); base.setIndex(I);
    base.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(12).fill([0, 1, 0]).flat(), 3));   // without normals three falls back to flat shading
    const geo = new THREE.InstancedBufferGeometry().copy(base);
    const off = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) { off[i * 4] = Math.random() * TILE; off[i * 4 + 1] = Math.random() * TILE; off[i * 4 + 2] = Math.random(); off[i * 4 + 3] = Math.random(); }
    geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
    geo.instanceCount = N;
    const gm = new THREE.MeshLambertMaterial({ map: tex.grassBlades, alphaTest: 0.42, side: THREE.DoubleSide });
    gm.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, gu);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 aOff; uniform vec3 uCam; uniform float uTime; uniform sampler2D tHeight, tNoise; varying vec3 vTint;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `
vec2 wp = mod(aOff.xy - uCam.xz + ${(TILE / 2).toFixed(1)}, ${TILE.toFixed(1)}) - ${(TILE / 2).toFixed(1)} + uCam.xz;
float dist = length(wp - uCam.xz);
vec4 hm = texture2D(tHeight, (wp + vec2(${HW}.0, ${HD}.0) + 0.5) / vec2(${NX}.0, ${NZ}.0));
float inside = step(abs(wp.x), ${HW - 1}.0) * step(abs(wp.y), ${HD - 1}.0);
float fade = (1.0 - smoothstep(${(TILE * 0.36).toFixed(1)}, ${(TILE * 0.48).toFixed(1)}, dist)) * (1.0 - smoothstep(0.06, 0.24, hm.g)) * inside;
float mac = texture2D(tNoise, wp * 0.0037).r, mac2 = texture2D(tNoise, wp * 0.029 + 0.37).r;
float sc = (0.65 + aOff.w * 0.9) * fade * mix(0.7, 1.25, mac);
float ca = cos(aOff.z * 6.2832), sa = sin(aOff.z * 6.2832);
vec3 transformed = vec3((position.x * ca - position.z * sa) * sc * ${GW}, position.y * sc * (0.75 + aOff.z * 0.7) * ${GH}, (position.x * sa + position.z * ca) * sc * ${GW});
float sway = sin(uTime * 1.7 + wp.x * 0.33 + wp.y * 0.27) * 0.13 + sin(uTime * 3.3 + wp.x * 1.3 + aOff.w * 6.0) * 0.045;
transformed.xz += vec2(sway, sway * 0.55) * position.y * 1.4 * ${GH};
transformed += vec3(wp.x, hm.r - 0.03, wp.y);
vTint = mix(vec3(0.66), vec3(1.2), mac) * mix(vec3(1.0), vec3(1.42, 1.2, 0.72), smoothstep(0.5, 0.78, mac2) * 0.55) * mix(0.55, 1.0, uv.y);`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTint;')
        .replace('#include <map_fragment>', `#include <map_fragment>\ndiffuseColor.rgb *= vTint * ${GC};`)
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
    };
    grass = new THREE.Mesh(geo, gm);
    grass.frustumCulled = false; grass.receiveShadow = true;
    group.add(grass);
  }

  return {
    group, heightTex,
    update(camera, time) { gu.uCam.value.copy(camera.position); gu.uTime.value = time; },
  };
}
