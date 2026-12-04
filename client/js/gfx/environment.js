// Sky, sun / moon + shadow rig, image-based lighting, fog — all driven by the time of day.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { installAtmosphere, ATMO, LAMPS, LAMP_SHADOW } from './atmosphere.js';
import { createLampBaker } from './lampshadow.js';

const DAY_FRAC = 0.62;                       // share of the cycle the sun spends above the horizon
const TILT = THREE.MathUtils.degToRad(50);   // noon sun stands 40° high: long shadows all day
const lerp = THREE.MathUtils.lerp, sstep = THREE.MathUtils.smoothstep;
const C = (r, g, b) => new THREE.Color(r, g, b);

/** phase 0..1 → hours on a 24 h clock (sunrise 06:00, sunset 18:00). */
export function clockOf(phase) {
  const h = phase < DAY_FRAC ? 6 + (12 * phase) / DAY_FRAC : 18 + (12 * (phase - DAY_FRAC)) / (1 - DAY_FRAC);
  return h % 24;
}

const NIGHT_VS = /* glsl */`varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w * 0.99999; }`;
const NIGHT_FS = /* glsl */`
  uniform vec3 uMoon; uniform float uNight, uTime; varying vec3 vDir;
  float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  void main(){
    vec3 d = normalize(vDir);
    float up = clamp(d.y, 0.0, 1.0);
    vec3 col = mix(vec3(0.030, 0.050, 0.095), vec3(0.006, 0.012, 0.030), pow(up, 0.55));        // deep blue vault, paler at the horizon
    vec3 p = d * 170.0, ip = floor(p), fp = fract(p) - 0.5; float h = h3(ip);
    float star = step(0.9915, h) * smoothstep(0.34, 0.0, length(fp)) * (0.45 + 0.55 * h3(ip + 3.1));
    star *= 0.75 + 0.25 * sin(uTime * (1.5 + h * 3.0) + h * 40.0);
    col += vec3(0.85, 0.92, 1.0) * star * 2.4 * smoothstep(-0.02, 0.2, d.y);
    float md = dot(d, uMoon);
    col += vec3(0.9, 0.95, 1.0) * (smoothstep(0.99955, 0.9997, md) * 3.4 + pow(max(md, 0.0), 700.0) * 0.5 + pow(max(md, 0.0), 40.0) * 0.07);
    gl_FragColor = vec4(col * uNight, 1.0);
  }`;

export function createEnvironment(gfx, world) {
  const { scene, renderer, q } = gfx;
  const sunDir = new THREE.Vector3(0.4, 0.5, 0.76).normalize(), moonDir = new THREE.Vector3(), lightDir = new THREE.Vector3();
  const sunYaw = (world && world.sunYaw) || 0, YAX = new THREE.Vector3(0, 1, 0);   // per map: which way the sun's path is turned
  installAtmosphere({ under: world && world.under, lampFace: gfx.qualityName === 'low' ? 64 : 128 });
  const baker = createLampBaker(renderer, scene, LAMP_SHADOW.rt, LAMP_SHADOW.F);
  gfx.sunDir = new THREE.Vector3().copy(sunDir); gfx.rayGain = 1;      // what the god-ray pass aims at

  const sky = new Sky();
  sky.scale.setScalar(q.viewDist * 0.55);
  const u = sky.material.uniforms;
  u.turbidity.value = 7; u.rayleigh.value = 1.9; u.mieCoefficient.value = 0.006; u.mieDirectionalG.value = 0.9;
  if (u.cloudCoverage) { u.cloudCoverage.value = 0.46; u.cloudDensity.value = 0.55; u.cloudElevation.value = 0.42; u.cloudScale.value = 0.00022; u.cloudSpeed.value = 0.000035; }
  sky.frustumCulled = false; sky.material.fog = false;
  scene.add(sky);
  // stars, moon and the dark-blue vault, added on top of the (black) night sky
  const nightU = { uMoon: { value: moonDir }, uNight: { value: 0 }, uTime: { value: 0 } };
  const night = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({ uniforms: nightU, vertexShader: NIGHT_VS, fragmentShader: NIGHT_FS, side: THREE.BackSide, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, fog: false }));
  night.scale.setScalar(q.viewDist * 0.5); night.frustumCulled = false; night.renderOrder = 1;
  scene.add(night);

  // Image-based lighting captured once from a mid-morning sky; its strength follows the daylight.
  // This light is not shadowed, so the sky is tamed before it becomes ambient light:
  //  - the glare around the sun is capped (IBL_CAP). It is tens of times brighter than the rest of the sky and acted as a
  //    second, shadowless sun that shone through walls and roofs and pushed every pale wall facing it to pure white.
  //    The real sun, which does cast shadows, is a little stronger in return (see update)
  //  - below the horizon the sky model repeats its bright horizon band; that half becomes the dull bounce of the ground
  //    (IBL_GROUND), so walls and ceilings are no longer lit from underneath
  //  - the blue is toned down a little (IBL_SAT), or everything in shade would turn cold
  // update() turns the map so that its brighter side stays on the sun's side (IBL_AZ: where the sun stood for the capture).
  const IBL_CAP = 2.0, IBL_SAT = 0.75, IBL_GROUND = 'vec3( 0.45, 0.43, 0.33 )', IBL_AZ = Math.atan2(sunDir.x, sunDir.z);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky(); envSky.scale.setScalar(1000); envSky.material.uniforms.sunPosition.value.copy(sunDir);
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG', 'cloudCoverage', 'cloudDensity', 'cloudElevation', 'cloudScale']) if (u[k]) envSky.material.uniforms[k].value = u[k].value;
  if (envSky.material.uniforms.showSunDisc) envSky.material.uniforms.showSunDisc.value = 0;
  envSky.material.fragmentShader = envSky.material.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );', /* glsl */`
    float iblL = dot( texColor, vec3( 0.2126, 0.7152, 0.0722 ) );
    texColor = mix( vec3( iblL ), texColor, ${IBL_SAT.toFixed(3)} ) * min( 1.0, ${IBL_CAP.toFixed(3)} / max( iblL, 0.0001 ) );
    texColor = mix( texColor, ${IBL_GROUND}, smoothstep( 0.02, -0.1, direction.y ) );
    gl_FragColor = vec4( texColor, 1.0 );`);
  envScene.add(envSky);
  const envRT = pmrem.fromScene(envScene, 0, 1, 2000);
  scene.environment = envRT.texture; gfx.viewScene.environment = envRT.texture;
  envSky.material.dispose(); pmrem.dispose();

  // linear-fog uniforms carry the global atmosphere parameters (see atmosphere.js): near = time, far = haze density
  const fogColor = new THREE.Color(0xa3b3c4);
  scene.fog = new THREE.Fog(fogColor, 0, 0.00078);
  scene.fog.density = 0.0016;                  // legacy value used by the particle shader
  scene.fog.tint = new THREE.Vector3(1, 1, 1); // how bright unlit things (smoke, painted treeline) should be right now

  const sun = new THREE.DirectionalLight(0xffd9ad, 3.9);
  sun.castShadow = true;
  const R = q.shadowRange;
  sun.shadow.mapSize.set(q.shadow, q.shadow);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 420 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00035; sun.shadow.normalBias = 0.045; sun.shadow.radius = 2.2;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xa9c6ee, 0x4c4234, 0.62);
  scene.add(hemi);
  // matching lights for the first-person weapon scene
  const vSun = new THREE.DirectionalLight(0xffd9ad, 3.0);
  const vHemi = new THREE.HemisphereLight(0xbcd3ee, 0x54493a, 0.75);
  gfx.viewScene.add(vSun, vHemi);

  // palette
  const SUN_HI = C(1.0, 0.85, 0.68), SUN_LO = C(1.0, 0.5, 0.22), MOON = C(0.56, 0.69, 1.0);
  const SKY_D = C(0.66, 0.78, 0.93), SKY_N = C(0.17, 0.25, 0.47), SKY_DUSK = C(0.86, 0.6, 0.5), GND_D = C(0.3, 0.26, 0.2), GND_N = C(0.045, 0.055, 0.085);
  const FOG_D = C(0.64, 0.7, 0.77), FOG_N = C(0.02, 0.03, 0.055), FOG_DUSK = C(0.78, 0.5, 0.36);
  const SC_D = C(1.08, 0.83, 0.58), SC_DUSK = C(1.3, 0.6, 0.26), SC_N = C(0.2, 0.27, 0.42);
  const col = new THREE.Color(), right = new THREE.Vector3(), up = new THREE.Vector3(), tgt = new THREE.Vector3(), fwd = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const texel = (2 * R) / q.shadow;
  const lamps = (world && world.lamps) || [], order = lamps.map((_, i) => i), dist = new Float32Array(lamps.length);
  const want = new Uint32Array(lamps.length), lampSlot = new Int16Array(lamps.length).fill(-1), slotLamp = new Array(LAMPS).fill(-1), slotBaked = new Uint8Array(LAMPS);
  let frame = 0, hazeNow = 0, hazeT = 0;
  const HAZE_D = C(0.6, 0.56, 0.49);
  const env = {
    sunDir, moonDir, sun, hemi, fogColor, viewSun: vSun, phase: 0.2, night: 0, daylight: 1, haze: 0,
    /** static scenery that stops lamp light (call once the village is built) */
    addLampOccluders(group) { baker.addOccluders(group); slotBaked.fill(0); },
    /** phase: 0 = sunrise, DAY_FRAC = sunset, 1 = next sunrise */
    update(camera, time, phase = 0.2) {
      env.phase = phase;
      const a = phase < DAY_FRAC ? (Math.PI * phase) / DAY_FRAC : Math.PI * (1 + (phase - DAY_FRAC) / (1 - DAY_FRAC));
      sunDir.set(Math.sin(a) * Math.sin(TILT), Math.sin(a) * Math.cos(TILT), -Math.cos(a)).normalize();
      if (sunYaw) sunDir.applyAxisAngle(YAX, sunYaw);          // on the Bund the sun comes up over the river
      moonDir.copy(sunDir).negate();
      const s = sunDir.y, day = sstep(s, -0.1, 0.14), dusk = sstep(s, -0.14, 0.02) * (1 - sstep(s, 0.06, 0.34)), nightF = 1 - sstep(s, -0.12, 0.05);
      env.night = nightF; env.daylight = day;
      // one shadow-casting light: the sun by day, the moon by night; its strength passes through zero at the hand-over
      const isSun = s > -0.02, I = isSun ? 5.2 * sstep(s, -0.02, 0.2) : 0.68 * sstep(-s, 0.02, 0.24);
      lightDir.copy(isSun ? sunDir : moonDir); lightDir.y = Math.max(lightDir.y, 0.085); lightDir.normalize();
      if (isSun) col.copy(SUN_LO).lerp(SUN_HI, sstep(s, 0.03, 0.42)); else col.copy(MOON);
      sun.color.copy(col); sun.intensity = I;
      vSun.color.copy(col); vSun.intensity = I * (isSun ? 0.58 : 0.77); vSun.position.copy(lightDir);
      hemi.color.copy(SKY_N).lerp(SKY_D, day).lerp(SKY_DUSK, dusk * 0.35); hemi.groundColor.copy(GND_N).lerp(GND_D, day); hemi.intensity = lerp(0.5, 0.62, day);
      vHemi.color.copy(hemi.color); vHemi.groundColor.copy(hemi.groundColor); vHemi.intensity = lerp(0.5, 0.75, day);
      scene.environmentIntensity = lerp(0.2, 1.5, day); gfx.viewScene.environmentIntensity = lerp(0.12, 0.8, day);
      scene.environmentRotation.y = gfx.viewScene.environmentRotation.y = Math.atan2(sunDir.x, sunDir.z) - IBL_AZ;   // the sky is brighter on the sun's side
      if (gfx.bloom) gfx.bloom.strength = lerp(0.16, 0.07, day);   // lamps and muzzle flashes glow more in the dark; by day the sun's glare must not haze the frame
      renderer.toneMappingExposure = lerp(0.95, 0.6, day);
      fogColor.copy(FOG_N).lerp(FOG_D, day).lerp(FOG_DUSK, dusk * 0.55);
      scene.fog.far = lerp(0.0011, 0.00078, day);
      // battle haze (0..1, set by the effects after explosions near the camera, see gfx/aftermath.js): the air fills with
      // dust — the distance closes in (up to about three times the usual haze after a full air raid, settling over a minute
      // or two) and takes the colour of dust and smoke. It eases in and out so no blast makes the air jump
      hazeNow += (Math.min(1, env.haze || 0) - hazeNow) * Math.min(1, (time - hazeT) * 0.5); hazeT = time;
      if (hazeNow > 0.002) { scene.fog.far *= 1 + 2.2 * hazeNow; fogColor.lerp(col.copy(HAZE_D).multiplyScalar(lerp(0.12, 1, day)), 0.45 * hazeNow); }
      scene.fog.near = time % 20000;
      const amb = lerp(0.2, 1, day); scene.fog.tint.set(lerp(0.13, 1, day) * (1 + dusk * 0.1), lerp(0.17, 1, day), lerp(0.28, 1, day));
      // sky
      if (u.time) u.time.value = time;
      u.sunPosition.value.copy(sunDir);
      { const hi = sstep(s, 0.2, 0.62); u.turbidity.value = lerp(7, 2.6, hi); u.rayleigh.value = lerp(1.9, 1.25, hi); u.mieCoefficient.value = lerp(0.006, 0.0032, hi); }   // a high sun would bleach the sky white
      sky.position.copy(camera.position); night.position.copy(camera.position);
      nightU.uNight.value = nightF; nightU.uTime.value = time; night.visible = nightF > 0.002;
      // god rays aim at whichever body is up
      gfx.sunDir.copy(isSun ? sunDir : moonDir); gfx.rayGain = isSun ? sstep(s, -0.02, 0.1) : 0.35 * sstep(-s, 0.04, 0.25);
      // shared atmosphere block (see atmosphere.js)
      col.copy(isSun ? SC_D : SC_N); if (isSun) col.lerp(SC_DUSK, dusk);
      ATMO[0] = gfx.sunDir.x; ATMO[1] = gfx.sunDir.y; ATMO[2] = gfx.sunDir.z; ATMO[3] = isSun ? sstep(s, -0.04, 0.12) : 0.6 * sstep(-s, 0.03, 0.2);
      ATMO[4] = col.r; ATMO[5] = col.g; ATMO[6] = col.b; ATMO[7] = amb;
      const gain = 6 * nightF;
      ATMO[8] = 1.0 * gain; ATMO[9] = 0.62 * gain; ATMO[10] = 0.3 * gain; ATMO[11] = nightF;
      if (nightF > 0.004 && lamps.length) {
        // the nearest lamps light the world; the last ones in the set fade out so nothing pops as you move.
        // Each active lamp owns a row (slot) of the occlusion atlas; a lamp's row is rendered once when it joins the set.
        const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
        for (let i = 0; i < lamps.length; i++) dist[i] = Math.hypot(lamps[i].x - cx, lamps[i].y - cy, lamps[i].z - cz);
        order.sort((p, q2) => dist[p] - dist[q2]);
        const n = Math.min(LAMPS, lamps.length), cut = lamps.length > LAMPS ? dist[order[LAMPS]] : 1e9;
        frame++;
        for (let k = 0; k < n; k++) want[order[k]] = frame;
        for (let k = 0; k < n; k++) {
          const li = order[k];
          if (lampSlot[li] >= 0) continue;
          let s = slotLamp.findIndex((l) => l < 0 || want[l] !== frame);
          if (slotLamp[s] >= 0) lampSlot[slotLamp[s]] = -1;
          slotLamp[s] = li; lampSlot[li] = s; slotBaked[s] = 0;
        }
        // nearest first, at most two lamps (12 small renders of the static scenery) per frame
        for (let k = 0, b = 0; k < n && b < 2; k++) { const s = lampSlot[order[k]]; if (!slotBaked[s]) { baker.bake(s, lamps[order[k]]); slotBaked[s] = 1; b++; } }
        for (let s = 0; s < LAMPS; s++) {
          const o = 12 + s * 4, li = slotLamp[s];
          if (li < 0 || want[li] !== frame || !slotBaked[s]) { ATMO[o + 3] = 0; continue; }
          const l = lamps[li];
          ATMO[o] = l.x; ATMO[o + 1] = l.y; ATMO[o + 2] = l.z; ATMO[o + 3] = l.i * (1 - sstep(dist[li] / cut, 0.72, 1.0));
        }
      }
      // shadow frustum follows the camera, snapped to shadow-map texels (stops shimmer while moving)
      right.crossVectors(UP, lightDir).normalize(); up.crossVectors(lightDir, right).normalize();
      camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
      tgt.copy(camera.position).addScaledVector(fwd, R * 0.55);
      const tx = tgt.dot(right), ty = tgt.dot(up);
      tgt.addScaledVector(right, Math.round(tx / texel) * texel - tx).addScaledVector(up, Math.round(ty / texel) * texel - ty);
      sun.target.position.copy(tgt);
      sun.position.copy(tgt).addScaledVector(lightDir, 220);
    },
  };
  return env;
}
