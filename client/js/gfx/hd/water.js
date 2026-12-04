// The Huangpu: a cheap river surface that still reads as water.
// No second render of the scene (planar mirrors cost a whole frame) and no extra passes: it is the ordinary lit material
// with its normal, colour and roughness rewritten per pixel —
//   swell and chop  eight travelling sine waves, summed analytically (their slopes give the normal directly)
//   ripples         two scrolling reads of a small tiling ripple map drawn once at start-up; faded out with distance so
//                   the far river settles into a calm mirror of the sky instead of shimmering
//   silt            the river is opaque and brown-green; slow streaks of lighter, muddier water drift with the tide
//   wind            patches of rougher water (cat's paws) break up the sky's reflection
//   foam            a thin broken line where the swell slaps the quay wall and the creek walls
// The sun's glitter path and the lamps along the quay come for free from the standard lighting.
import * as THREE from 'three';
import { mulberry32 } from '/shared/util.js';

// tiling ripple normal map: random plane waves with whole-number frequencies, so it wraps exactly
function rippleMap(size = 256) {
  const rnd = mulberry32(4407), waves = [];
  for (let i = 0; i < 28; i++) { const kx = Math.round((rnd() * 2 - 1) * 11), ky = Math.round((rnd() * 2 - 1) * 11), k = Math.hypot(kx, ky) || 1; waves.push([kx, ky, 1 / Math.pow(k, 1.15), rnd() * 6.283]); }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x / size) * 6.2832, v = (y / size) * 6.2832; let dx = 0, dy = 0;
    for (const [kx, ky, a, ph] of waves) { const c = Math.cos(kx * u + ky * v + ph) * a; dx += c * kx; dy += c * ky; }
    const o = (y * size + x) * 4; data[o] = Math.max(0, Math.min(255, 128 + dx * 9)); data[o + 1] = Math.max(0, Math.min(255, 128 + dy * 9)); data[o + 2] = 255; data[o + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

/** @param bund world.bund (QZ quay line, CREEK0/CREEK1 the creek's walls) */
export function createWater(bund, gfx) {
  if (!gfx || gfx.qualityName === 'low') return null;
  const uni = { uWTime: { value: 0 }, uWRipple: { value: rippleMap() }, uWShore: { value: new THREE.Vector3(bund.QZ + 0.62, bund.CREEK0 + 0.5, bund.CREEK1 - 0.5) }, uWNight: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ color: 0x6a5f40, roughness: 0.12, metalness: 0, envMapIntensity: 0.95 });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWaterW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
uniform float uWTime; uniform sampler2D uWRipple; uniform vec3 uWShore; uniform float uWNight;
varying vec3 vWaterW;
float wNoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  float a = fract( sin( dot( i, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ), b = fract( sin( dot( i + vec2( 1.0, 0.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
  float c = fract( sin( dot( i + vec2( 0.0, 1.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 ), d = fract( sin( dot( i + vec2( 1.0, 1.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
  return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y ); }
// slope of the surface (d height / dx, d height / dz) and a measure of how steep it is here
vec2 wSlope( vec2 p, float dist, out float crest ) {
  vec2 s = vec2( 0.0 ); crest = 0.0;
  // direction, wavelength (m), steepness, speed (m/s): the tide sets along the river (x), the wind chops across it
  #define WAVE( dx, dz, len, steep, spd ) { vec2 d = normalize( vec2( dx, dz ) ); float k = 6.2832 / len, ph = dot( d, p ) * k - uWTime * spd * k; float c = cos( ph ); s += d * ( steep * c ); crest += steep * sin( ph ); }
  float mid = smoothstep( 520.0, 90.0, dist ), fine = smoothstep( 190.0, 14.0, dist );
  WAVE( 1.0, 0.25, 23.0, 0.045, 1.6 ) WAVE( 0.8, -0.5, 14.0, 0.04, 1.3 ) WAVE( 0.2, 1.0, 9.5, 0.035, 1.1 )
  s *= 0.45 + 0.55 * mid;
  vec2 m = vec2( 0.0 ); float cm = 0.0;
  { vec2 s0 = s; float c0 = crest; s = vec2( 0.0 ); crest = 0.0;
    WAVE( 1.0, 0.6, 4.6, 0.06, 0.9 ) WAVE( -0.4, 1.0, 3.1, 0.055, 0.8 ) WAVE( 0.9, -0.3, 2.2, 0.05, 0.7 ) WAVE( 0.3, 0.9, 1.5, 0.045, 0.6 ) WAVE( -0.7, 0.5, 1.05, 0.04, 0.55 )
    m = s; cm = crest; s = s0 + m * mid; crest = c0 + cm * mid; }
  vec2 r1 = texture2D( uWRipple, p * 0.19 + uWTime * vec2( 0.021, 0.013 ) ).xy - 0.5, r2 = texture2D( uWRipple, p * 0.47 + uWTime * vec2( -0.033, 0.027 ) ).xy - 0.5, r3 = texture2D( uWRipple, p * 0.043 + uWTime * vec2( 0.006, -0.004 ) ).xy - 0.5;
  s += ( r1 * 0.62 + r2 * 0.45 ) * fine + r3 * 0.22 * mid;
  return s;
}`).replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
float wDist = length( cameraPosition - vWaterW ), wCrest;
vec2 wS = wSlope( vWaterW.xz, wDist, wCrest );
{
  vec2 p = vWaterW.xz;
  float silt = wNoise( p * vec2( 0.012, 0.045 ) + vec2( uWTime * 0.01, 0.0 ) ) * 0.6 + wNoise( p * vec2( 0.05, 0.13 ) - vec2( uWTime * 0.02, 0.0 ) ) * 0.4;
  diffuseColor.rgb *= mix( vec3( 0.78, 0.8, 0.84 ), vec3( 1.2, 1.12, 0.9 ), smoothstep( 0.3, 0.75, silt ) );
  diffuseColor.rgb *= 0.9 + 0.5 * clamp( wCrest, -0.2, 0.3 );                                    // crests catch the light, troughs are darker
  // foam: against the quay (water lies east of it) and against the creek's two walls (water lies between them, west of the quay line)
  float dq = vWaterW.z - uWShore.x, dc = min( vWaterW.x - uWShore.y, uWShore.z - vWaterW.x );
  float edge = vWaterW.z < uWShore.x - 0.6 ? dc : ( vWaterW.x > uWShore.y - 3.0 && vWaterW.x < uWShore.z + 3.0 ? 9.0 : dq );
  float lap = 0.5 + 0.5 * sin( uWTime * 0.9 + p.x * 0.21 + p.y * 0.13 + wNoise( p * 0.4 ) * 4.0 );
  float foam = smoothstep( 0.5 + 1.7 * lap, 0.0, edge ) * step( 0.0, edge ) * smoothstep( 0.32, 0.62, wNoise( p * 3.1 + uWTime * vec2( 0.3, 0.1 ) ) * 0.6 + wNoise( p * 9.0 - uWTime * 0.2 ) * 0.4 + 0.25 * lap );
  foam *= smoothstep( 160.0, 30.0, wDist );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.82, 0.83, 0.78 ), foam * 0.85 );
  wCrest = foam;
}`).replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
{
  float gust = wNoise( vWaterW.xz * 0.018 + uWTime * vec2( 0.03, 0.012 ) );
  roughnessFactor = mix( 0.06, 0.2, smoothstep( 0.45, 0.8, gust ) ) + wCrest * 0.5;
  roughnessFactor = max( roughnessFactor, 0.05 + 0.2 * smoothstep( 150.0, 900.0, wDist ) );      // far water: the unresolved ripples act as roughness
}`).replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
normal = normalize( mat3( viewMatrix ) * normalize( vec3( -wS.x, 1.0, -wS.y ) ) );`);
  };
  material.customProgramCacheKey = () => 'hd-water';
  return { material, update(time, night) { uni.uWTime.value = time; uni.uWNight.value = night; } };
}
