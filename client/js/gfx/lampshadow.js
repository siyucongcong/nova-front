// Occlusion for the village night lights. The lamps themselves stay analytic (atmosphere.js lights every lit surface
// around the 14 nearest of them), but each lamp now gets a tiny static "distance cube": six 90° views from the bulb,
// storing how far the light reaches before it hits a wall. The fog shader compares a fragment's distance to the lamp
// with that value, so the light stops at walls, roofs and floors instead of glowing straight through them.
//
// Lamps and buildings never move, so a cube is rendered once, when its lamp joins the nearest-14 set, into a slot of one
// shared atlas (6 faces across × LAMPS slots down), a couple of lamps per frame. Only static, opaque scenery is drawn
// into it — no foliage, soldiers, tanks or door / shutter boards — so a closed shutter does not block light (yet).
import * as THREE from 'three';

export const RANGE = 10;                       // metres: atmosphere.js fades a lamp to zero at sqrt(1 / 0.0105) ≈ 9.8 m
export const OCCLUDER_LAYER = 7;

// Face i looks along FACES[i].f with the image's +x / +y along r / u (the same vectors three's lookAt produces).
export const FACES = (() => {
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  return dirs.map((d) => {
    const f = new THREE.Vector3(...d), up = Math.abs(d[1]) ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const z = f.clone().negate(), r = new THREE.Vector3().crossVectors(up, z).normalize(), u = new THREE.Vector3().crossVectors(z, r);
    return { f, up, r, u };
  });
})();

/** GLSL: float lampVis( int slot, vec3 d ) — 0 (blocked) … 1 (lit) for a fragment at offset d from the lamp in that slot. */
export function lampShadowGLSL(F, slots) {
  const n = (v) => v.toFixed(1), v3 = (v) => `vec3(${n(v.x)}, ${n(v.y)}, ${n(v.z)})`;
  const pick = FACES.map((fc, i) => `if ( f == ${i} ) st = vec3( dot( d, ${v3(fc.r)} ), dot( d, ${v3(fc.u)} ), dot( d, ${v3(fc.f)} ) );`).join(' else ');
  return /* glsl */`
  uniform sampler2D uLampShadow;
  float lampTap( vec2 tile, vec2 t, float dist ) {
    t = clamp( t, vec2( 0.5 ), vec2( ${n(F - 0.5)} ) );
    return step( dist, texture2D( uLampShadow, ( tile + t ) / vec2( ${n(F * 6)}, ${n(F * slots)} ) ).r * ${n(RANGE)} );
  }
  float lampVis( int slot, vec3 d ) {
    vec3 a = abs( d ); int f;
    if ( a.x >= a.y && a.x >= a.z ) f = d.x > 0.0 ? 0 : 1; else if ( a.y >= a.z ) f = d.y > 0.0 ? 2 : 3; else f = d.z > 0.0 ? 4 : 5;
    vec3 st = vec3( 0.0, 0.0, 1.0 ); ${pick}
    vec2 t = ( st.xy / st.z * 0.5 + 0.5 ) * ${n(F)} - 0.5, fl = floor( t ), fr = t - fl;
    float dist = length( d ); dist -= 0.05 + 0.03 * dist;                 // bias grows with the texel footprint
    vec2 tile = vec2( float( f ), float( slot ) ) * ${n(F)};
    // 2x2 taps blended bilinearly: soft-edged shadows for the price of four lookups
    return mix( mix( lampTap( tile, fl + vec2( 0.5, 0.5 ), dist ), lampTap( tile, fl + vec2( 1.5, 0.5 ), dist ), fr.x ),
                mix( lampTap( tile, fl + vec2( 0.5, 1.5 ), dist ), lampTap( tile, fl + vec2( 1.5, 1.5 ), dist ), fr.x ), fr.y );
  }`;
}

/** The atlas the fog shader reads; created up front so materials can reference it before the renderer exists. */
export function createLampAtlas(F, slots) {
  const rt = new THREE.WebGLRenderTarget(F * 6, F * slots, { type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: true });
  rt.texture.name = 'lampShadowAtlas';
  return rt;
}

export function createLampBaker(renderer, scene, rt, F) {
  const cam = new THREE.PerspectiveCamera(90, 1, 0.05, RANGE + 0.5);
  cam.layers.set(OCCLUDER_LAYER);
  const lampPos = new THREE.Vector3(), tmp = new THREE.Vector3();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uLamp: { value: lampPos } },
    vertexShader: /* glsl */`varying vec3 vW; void main() { vec4 p = vec4( position, 1.0 );
      #ifdef USE_INSTANCING
        p = instanceMatrix * p;
      #endif
      vec4 w = modelMatrix * p; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`uniform vec3 uLamp; varying vec3 vW; void main() { gl_FragColor = vec4( length( vW - uLamp ) / ${RANGE.toFixed(1)}, 0.0, 0.0, 1.0 ); }`,
    side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
  const clear = new THREE.Color(), vp = new THREE.Vector4(), sc = new THREE.Vector4();
  let cleared = false;
  return {
    /** mark the static, opaque meshes of a group as light blockers */
    addOccluders(group) {
      group.traverse((o) => {
        if (!o.isMesh || o.isSkinnedMesh) return;
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        if (!m || m.transparent || m.alphaTest > 0 || !o.castShadow) return;
        o.layers.enable(OCCLUDER_LAYER);
      });
    },
    /** render lamp {x,y,z} into atlas row `slot` */
    bake(slot, l) {
      const prevRT = renderer.getRenderTarget(), prevAuto = renderer.autoClear, prevShadow = renderer.shadowMap.autoUpdate, prevAlpha = renderer.getClearAlpha();
      const prevOverride = scene.overrideMaterial, prevBg = scene.background;
      renderer.getClearColor(clear); renderer.getViewport(vp); renderer.getScissor(sc); const prevScT = renderer.getScissorTest();
      renderer.setRenderTarget(rt); renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
      scene.overrideMaterial = mat; scene.background = null;
      renderer.setClearColor(0xffffff, 1);
      if (!cleared) { renderer.setScissorTest(false); renderer.clear(); cleared = true; }
      renderer.setScissorTest(true);
      lampPos.set(l.x, l.y, l.z); cam.position.copy(lampPos);
      for (let i = 0; i < 6; i++) {
        const fc = FACES[i];
        cam.up.copy(fc.up); cam.lookAt(tmp.copy(lampPos).add(fc.f)); cam.updateMatrixWorld();
        renderer.setViewport(i * F, slot * F, F, F); renderer.setScissor(i * F, slot * F, F, F);
        renderer.clear(true, true, false);
        renderer.render(scene, cam);
      }
      scene.overrideMaterial = prevOverride; scene.background = prevBg;
      renderer.setRenderTarget(prevRT); renderer.setViewport(vp); renderer.setScissor(sc); renderer.setScissorTest(prevScT);
      renderer.setClearColor(clear, prevAlpha); renderer.autoClear = prevAuto; renderer.shadowMap.autoUpdate = prevShadow;
    },
  };
}
