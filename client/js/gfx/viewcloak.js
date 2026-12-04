// The Phantom's cloak as he sees it himself: his own hands and pistols turn into see-through glass with a blue light
// running over them. Only the first-person meshes change — nothing is laid over the picture and the camera is not touched
// (comfort.js: effects on the weapon alone are fine, lens effects are not).
//
// How: every lit material under the view's root is swapped for a copy whose fragment shader ends with a "cloak" step
// (driven by the uniforms below, shared by all copies). While the cloak is on, the copies are drawn as transparent
// surfaces behind a depth-only twin of each mesh, so that only the nearest surface is blended: the back of a sleeve or
// the inside of a slide never shows through the front, the silhouette stays clean and the sights stay readable.
//   uCloak  0 → 1   how far the cloak has closed. It closes from the wrists out to the muzzles and opens the other way,
//                   with a bright seam where it is closing.
//   uAds    0 → 1   aiming: the running light is turned down so that nothing glows over the point of aim
//   uEnd    0 → 1   the last moments of the cloak: a slow pulse, the glass thickens
//   uGain           brightness of the light: lower at night, when the picture is exposed for the dark
import * as THREE from 'three';
import { clamp, damp } from '/shared/util.js';

const T_ON = 0.45, T_OFF = 0.3;              // seconds for the cloak to close over the weapon / to open again

const PARS = /* glsl */`
uniform float uCloak, uCloakTime, uCloakAds, uCloakEnd, uCloakGain;
float cloakHash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float cloakNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cloakHash(i), cloakHash(i + vec3(1, 0, 0)), f.x), mix(cloakHash(i + vec3(0, 1, 0)), cloakHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(cloakHash(i + vec3(0, 0, 1)), cloakHash(i + vec3(1, 0, 1)), f.x), mix(cloakHash(i + vec3(0, 1, 1)), cloakHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;
// (runs right after the lit colour is written; view space is the space the weapon is held in, metres, -z ahead)
const MAIN = /* glsl */`
if (uCloak > 0.0) {
  vec3 cp = -vViewPosition;
  float cn = cloakNoise(cp * 30.0);
  // the cloak closes from the wrists (near) to the muzzles (far)
  float along = clamp((-cp.z - 0.14) / 0.5, 0.0, 1.0);
  float c = smoothstep(0.0, 0.12, uCloak * 1.2 - along - cn * 0.08);
  float seam = c * (1.0 - c) * 4.0;
  // rim: only what turns right away from the eye catches the light (seen from behind, most of a pistol is near grazing:
  // that part only gets a faint sheen, or the whole weapon would glow and hide what is behind it)
  float facing = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
  float rim = smoothstep(0.8, 1.0, 1.0 - facing); rim *= rim;
  float sheen = (1.0 - facing) * (1.0 - facing);
  // the running light: bright lines travelling out along the weapon toward the muzzle, a finer set between them,
  // both swelling and fading with a slow wave. Turned down while aiming.
  float t = uCloakTime, quiet = 1.0 - 0.7 * uCloakAds;
  float s = -cp.z + cp.y * 0.6 + cp.x * 0.25;
  float wave = 0.5 + 0.5 * sin(s * 9.0 - t * 1.1);
  float cl = cloakNoise(cp * 11.0);
  float f1 = fract(s * 7.0 - t * 0.9 + cl * 0.16), f2 = fract(s * 23.0 + cp.x * 5.0 - t * 1.7 + cl * 0.5);
  float line = pow(f1, 8.0) * smoothstep(1.0, 0.965, f1) * (0.35 + 0.65 * wave);      // a sharp front with a tail behind it
  float fine = pow(f2, 10.0) * smoothstep(1.0, 0.94, f2) * 0.3 * wave;
  float flow = (line + fine) * quiet;
  float pulse = uCloakEnd * (0.5 + 0.5 * sin(t * 9.0));
  vec3 lit = gl_FragColor.rgb;
  float lum = dot(lit, vec3(0.299, 0.587, 0.114));
  vec3 blue = vec3(0.1, 0.42, 1.0), ice = vec3(0.5, 0.82, 1.0);
  vec3 body = vec3(0.1, 0.32, 0.85) * (0.04 + 0.96 * min(lum, 1.4)) * uCloakGain;      // blue glass, lit like the thing it was
  float alpha = clamp(0.27 + rim * 0.4 + sheen * 0.08 + pulse * 0.12, 0.0, 0.85);
  vec3 glow = (blue * (0.03 + sheen * 0.13 + rim * 0.9 + flow * 1.0 + pulse * 0.12) + ice * (rim * rim * 0.3 + line * quiet * 0.1 + seam * 1.2)) * uCloakGain;
  // (premultiplied: the glass is blended, the light is added on top — see the blending of the copies below)
  gl_FragColor = vec4(mix(lit, body * alpha + glow, c), mix(1.0, alpha, c));
} else gl_FragColor.a = 1.0;
`;

export class ViewCloak {
  /** root: the view's root group, complete. skip: meshes to leave alone (spent cases and the like). */
  constructor(root, skip = []) {
    this.U = { uCloak: { value: 0 }, uCloakTime: { value: 0 }, uCloakAds: { value: 0 }, uCloakEnd: { value: 0 }, uCloakGain: { value: 1 } };
    this.k = 0; this.end = 0; this.live = false; this.warm = 2; this.mats = []; this.twins = [];
    const no = new Set(skip), made = new Map(), U = this.U;
    this.depth = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
    const copy = (src) => {
      if (!src || !src.isMeshStandardMaterial || src.transparent) return src;
      let m = made.get(src);
      if (m) return m;
      m = src.clone(); m.userData = src.userData; if (src.defines) m.defines = { ...src.defines };
      const before = src.onBeforeCompile, key = src.customProgramCacheKey();
      m.onBeforeCompile = function (sh, r) {
        before.call(this, sh, r);
        Object.assign(sh.uniforms, U);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS).replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + MAIN);
      };
      m.customProgramCacheKey = () => 'nf-viewcloak|' + key;
      m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;      // used only while `transparent` is on
      made.set(src, m); this.mats.push({ m, depthWrite: m.depthWrite });
      return m;
    };
    const list = [];
    root.traverse((o) => { if (o.isMesh && !no.has(o)) list.push(o); });
    for (const o of list) {
      const was = o.material; o.material = Array.isArray(was) ? was.map(copy) : copy(was);
      if (o.material === was || (Array.isArray(was) && o.material.every((m, i) => m === was[i]))) continue;
      // the depth-only twin rides on the mesh itself: it is shown, hidden and moved with it
      let tw;
      if (o.isSkinnedMesh) { tw = new THREE.SkinnedMesh(o.geometry, this.depth); tw.bind(o.skeleton, o.bindMatrix); } else tw = new THREE.Mesh(o.geometry, this.depth);
      tw.frustumCulled = false; tw.renderOrder = -1; o.add(tw); this.twins.push(tw);
    }
    this._apply(true);            // the first frames draw the twins once, so that their shader is ready before the cloak is first used
  }
  _apply(on) {
    this.live = on;
    for (const e of this.mats) { e.m.transparent = on; e.m.depthWrite = on ? false : e.depthWrite; }
    for (const t of this.twins) t.visible = on;
  }
  /** on: cloaked right now; frac: how much of the cloak's time is left (1 → 0); time: game clock; ads: 0..1 aiming;
   *  gain: brightness of the light (1 by day; less at night, where the picture is exposed for the dark) */
  update(dt, on, frac, time, ads, gain = 1) {
    this.k = clamp(this.k + (on ? dt / T_ON : -dt / T_OFF), 0, 1);
    this.end = damp(this.end, on && frac < 0.2 ? 1 : 0, 8, dt);
    const U = this.U; U.uCloak.value = this.k; U.uCloakTime.value = time; U.uCloakAds.value = ads; U.uCloakEnd.value = this.end; U.uCloakGain.value = gain;
    if (this.warm > 0) { this.warm--; return; }
    const want = this.k > 0;
    if (want !== this.live) this._apply(want);
  }
  /** straight back to solid (the view was put away, he died) */
  clear() { this.k = 0; this.end = 0; this.U.uCloak.value = 0; if (this.warm <= 0 && this.live) this._apply(false); }
  dispose() { for (const e of this.mats) e.m.dispose(); this.depth.dispose(); }
}
