// Global atmosphere: replaces three's fog shader chunks, so EVERY lit material in the world gets the same analytic height fog,
// sun / moon in-scattering, drifting cloud shadows, underground gloom and — after dusk — the glow of the village lamps.
// No per-material work: the parameters live in one shared Float32Array that is injected into every built-in material's
// uniform table (three copies typed arrays by reference when it clones uniforms, so one write per frame updates them all).
// The linear-fog uniforms are repurposed too: scene.fog.near = time (s), scene.fog.far = haze density.
import * as THREE from 'three';
import { lampShadowGLSL, createLampAtlas } from './lampshadow.js';

export const LAMPS = 14;
/** vec4 uAtmo[3 + LAMPS]:
 *  [0] xyz = direction to the sun (or moon),  w = in-scatter strength
 *  [1] rgb = in-scatter colour,               w = ambient level (1 = full daylight) — keeps cellars equally lit at any hour
 *  [2] rgb = lamp colour x gain,              w = night factor (0 = lamps off)
 *  [3…] xyz = lamp position,                  w = lamp strength (entry i = row i of the lamp occlusion atlas) */
export const ATMO = new Float32Array(4 * (3 + LAMPS));
/** per-lamp occlusion (see lampshadow.js); created by installAtmosphere */
export const LAMP_SHADOW = { rt: null, F: 128 };

export function installAtmosphere({ base = 0.5, falloff = 0.055, cloudShadow = 0.4, under = null, lampFace = 128 } = {}) {
  const C = THREE.ShaderChunk, n = (v) => v.toFixed(4), v3 = (a) => `vec3(${n(a[0])}, ${n(a[1])}, ${n(a[2])})`;
  ATMO.set([0.4, 0.5, 0.76, 1, 1.08, 0.83, 0.58, 1, 0, 0, 0, 0]);
  LAMP_SHADOW.F = lampFace; LAMP_SHADOW.rt = createLampAtlas(lampFace, LAMPS);
  // The occlusion atlas is a render-target texture, which three refuses to clone with the rest of a material's uniforms.
  // Every built-in material shares this one uniform object instead (it never changes), handed over after the clone.
  const shadowU = { value: LAMP_SHADOW.rt.texture };
  if (!THREE.UniformsUtils.__lampPatched) {
    const clone = THREE.UniformsUtils.clone;
    THREE.UniformsUtils.clone = (src) => {
      if (!src || !src.uLampShadow) return clone(src);
      const { uLampShadow, ...rest } = src, out = clone(rest);
      out.uLampShadow = uLampShadow;
      return out;
    };
    THREE.UniformsUtils.__lampPatched = true;
  }
  THREE.UniformsLib.fog.uAtmo = { value: ATMO };
  for (const k in THREE.ShaderLib) if (THREE.ShaderLib[k].uniforms && THREE.ShaderLib[k].uniforms.fogColor) { THREE.ShaderLib[k].uniforms.uAtmo = { value: ATMO }; THREE.ShaderLib[k].uniforms.uLampShadow = shadowU; }
  // roofed underground rooms (crypt, tunnel, cellar): no sky light down there, only the glow of their own lamps
  let ug = '';
  if (under && under.rects.length) {
    const inside = under.rects.map((r) => `( p.x > ${n(r[0])} && p.x < ${n(r[2])} && p.z > ${n(r[1])} && p.z < ${n(r[3])} )`).join(' || ');
    const lamps = under.lamps.map((l) => `l += 1.0 / ( 1.0 + dot( p - ${v3(l)}, p - ${v3(l)} ) * 0.22 );`).join(' ');
    ug = `{ vec3 p = vFogWorld; if ( p.y < ${n(under.y)} && ( ${inside} ) ) { aUnder = true; float l = 0.0; ${lamps} gl_FragColor.rgb *= ( 0.2 + vec3( 1.56, 1.15, 0.75 ) * min( l, 1.6 ) ) / max( uAtmo[ 1 ].w, 0.1 ); } }`;
  }
  C.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying float vFogDepth; varying vec3 vFogWorld;
#endif`;
  C.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = cameraPosition + mvPosition.xyz * mat3( viewMatrix );
#endif`;
  C.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogWorld;
  uniform vec4 uAtmo[ ${3 + LAMPS} ];
  ${lampShadowGLSL(lampFace, LAMPS)}
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear; uniform float fogFar;
  #endif
  float atmoHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float atmoNoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( atmoHash( i ), atmoHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( atmoHash( i + vec2( 0.0, 1.0 ) ), atmoHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }
#endif`;
  C.fog_fragment = /* glsl */`
#ifdef USE_FOG
  #ifdef FOG_EXP2
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth ) );
  #else
  {
    bool aUnder = false;
    ${ug}
    vec3 aRay = vFogWorld - cameraPosition; float aDist = length( aRay ); vec3 aDir = aRay / max( aDist, 0.001 );
    if ( ! aUnder ) {
      // cloud shadows sliding across the village (they fade out with the daylight)
      vec2 cp = vFogWorld.xz * 0.0042 + vec2( fogNear * 0.011, fogNear * 0.0045 );
      float cl = atmoNoise( cp ) * 0.6 + atmoNoise( cp * 2.3 + 7.1 ) * 0.28 + atmoNoise( cp * 5.3 + 3.7 ) * 0.12;
      gl_FragColor.rgb *= 1.0 - ${n(cloudShadow)} * smoothstep( 0.3, 0.9, uAtmo[ 1 ].w ) * smoothstep( 0.44, 0.7, cl );
      // street lamps and lit rooms: pools of warm light after dusk
      if ( uAtmo[ 2 ].w > 0.004 ) {
        float ls = 0.0;
        // each lamp stops at the first wall between it and the surface (static occlusion cube, lampshadow.js)
        for ( int i = 0; i < ${LAMPS}; i ++ ) { vec4 L = uAtmo[ 3 + i ]; vec3 dl = vFogWorld - L.xyz; float q = max( 0.0, 1.0 - dot( dl, dl ) * 0.0105 ); if ( q * L.w > 0.0 ) ls += L.w * q * q * lampVis( i, dl ); }
        gl_FragColor.rgb *= 1.0 + uAtmo[ 2 ].rgb * min( ls, 1.7 );
      }
    }
    // height fog: density decays with altitude, integrated analytically along the view ray
    float h0 = cameraPosition.y - ${n(base)}, dy = aRay.y, hk = ${n(falloff)};
    float fa = abs( dy ) > 0.02 ? ( exp( - hk * h0 ) - exp( - hk * ( h0 + dy ) ) ) / ( hk * dy ) : exp( - hk * h0 );
    float fogF = 1.0 - exp( - fogFar * aDist * ( 0.45 + 1.25 * clamp( fa, 0.0, 6.0 ) ) );
    // in-scattering: bright toward the sun (or moon), the sky's own colour away from it
    float sd = max( dot( aDir, uAtmo[ 0 ].xyz ), 0.0 );
    vec3 fc = mix( fogColor, uAtmo[ 1 ].rgb, pow( sd, 6.0 ) * 0.5 * uAtmo[ 0 ].w ) + uAtmo[ 1 ].rgb * pow( sd, 64.0 ) * 0.3 * uAtmo[ 0 ].w;
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fc, fogF );
  }
  #endif
#endif`;
}
