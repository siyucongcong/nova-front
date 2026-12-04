// Renderer, cameras, post-processing chain and quality presets.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { comfort, FramePacer } from '../comfort.js';

export const QUALITY = {
  low:    { pixelRatio: 0.75, maxPixels: 1.3e6, msaa: 0, shadow: 1024, shadowRange: 55, grass: 0,      bloom: false, ao: 0,  rays: false, treeShadows: false, viewDist: 1700, grassRange: 60 },
  medium: { pixelRatio: 1.0, maxPixels: 2.4e6,  msaa: 2, shadow: 2048, shadowRange: 70, grass: 45000,  bloom: true,  ao: 8,  rays: true,  treeShadows: true,  viewDist: 2400, grassRange: 70 },
  high:   { pixelRatio: 1.0, maxPixels: 4.1e6,  msaa: 4, shadow: 4096, shadowRange: 85, grass: 100000, bloom: true,  ao: 12, rays: true,  treeShadows: true,  viewDist: 2800, grassRange: 90 },
  ultra:  { pixelRatio: 1.5, maxPixels: 8.4e6,  msaa: 4, shadow: 4096, shadowRange: 100, grass: 170000, bloom: true, ao: 16, rays: true,  treeShadows: true,  viewDist: 3000, grassRange: 100 },
};

const QUAD_VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// Screen-space ambient occlusion straight from the scene depth buffer (normals are rebuilt from depth, so foliage,
// skinned soldiers and displaced grass are all handled), then composited together with the sun's light shafts.
const AO_FS = /* glsl */`
  uniform sampler2D tDepth; uniform mat4 uProj, uProjInv; uniform vec2 uTexel; uniform float uRadius; varying vec2 vUv;
  vec3 vpos(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
  float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  void main(){
    if (texture2D(tDepth, vUv).x >= 0.999995) { gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0); return; }
    vec3 P = vpos(vUv);
    vec3 a1 = vpos(vUv + vec2(uTexel.x, 0.0)) - P, a2 = P - vpos(vUv - vec2(uTexel.x, 0.0)), b1 = vpos(vUv + vec2(0.0, uTexel.y)) - P, b2 = P - vpos(vUv - vec2(0.0, uTexel.y));
    vec3 N = normalize(cross(abs(a1.z) < abs(a2.z) ? a1 : a2, abs(b1.z) < abs(b2.z) ? b1 : b2));
    float rot = ign(gl_FragCoord.xy) * 6.2832, sum = 0.0, R = uRadius * (1.0 + -P.z * 0.012);
    vec2 sc = vec2(uProj[0][0], uProj[1][1]) * 0.5 * R / max(-P.z, 0.25);
    for (int i = 0; i < NS; i++) {
      float fi = (float(i) + 0.5) / float(NS), an = rot + float(i) * 2.39996;
      vec3 v = vpos(vUv + vec2(cos(an), sin(an)) * sc * sqrt(fi)) - P; float d2 = dot(v, v);
      sum += max(dot(N, v) - 0.015 + P.z * 0.0012, 0.0) / (d2 + 0.012) * R * (1.0 - smoothstep(R * R, R * R * 3.0, d2));
    }
    float ao = clamp(1.0 - sum / float(NS) * 1.15, 0.0, 1.0);
    gl_FragColor = vec4(mix(ao, 1.0, smoothstep(70.0, 150.0, -P.z)), clamp(-P.z / 250.0, 0.0, 1.0), 0.0, 1.0);
  }`;
const MIX_FS = /* glsl */`
  uniform sampler2D tDiffuse, tAO; uniform vec2 uTexel, uSun; uniform float uSunVis, uAspect, uAo, uRays; varying vec2 vUv;
  float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  void main(){
    vec3 col = texture2D(tDiffuse, vUv).rgb;
    if (uAo > 0.0) {                                    // depth-aware 4x4 blur of the half-resolution AO
      float cz = texture2D(tAO, vUv).g, ao = 0.0, ws = 0.0;
      for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) { vec2 s = texture2D(tAO, vUv + (vec2(float(x), float(y)) - 0.5) * uTexel).rg; float w = 1.0 / (0.0015 + abs(s.g - cz)); ao += s.r * w; ws += w; }
      ao /= ws; col *= mix(vec3(1.0), vec3(ao, ao * 1.01, ao * 1.03), uAo);
    }
    if (uRays > 0.0 && uSunVis > 0.002) {               // crepuscular rays: march toward the sun through the bright sky
      vec2 d = uSun - vUv, st = d * (0.9 / 24.0), p = vUv + st * ign(gl_FragCoord.xy); vec3 acc = vec3(0.0); float w = 1.0;
      for (int i = 0; i < 24; i++) { vec3 s = min(texture2D(tDiffuse, clamp(p, 0.002, 0.998)).rgb, vec3(7.0)); acc += s * smoothstep(2.2, 4.5, max(s.r, max(s.g, s.b))) * w; w *= 0.955; p += st; }
      col += acc * (uRays * uSunVis / 24.0) * (0.3 + 0.7 * (1.0 - smoothstep(0.0, 1.0, length(d * vec2(uAspect, 1.0)))));
    }
    gl_FragColor = vec4(col, 1.0);
  }`;
class AtmoPass extends Pass {
  constructor(gfx, q, w, h) {
    super(); this.gfx = gfx; this.q = q;
    this.aoRT = new THREE.WebGLRenderTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), { type: THREE.HalfFloatType, depthBuffer: false });
    this.aoMat = new THREE.ShaderMaterial({ defines: { NS: q.ao || 8 }, uniforms: { tDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 0.75 } }, vertexShader: QUAD_VS, fragmentShader: AO_FS, depthTest: false, depthWrite: false });
    this.mixMat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, tAO: { value: this.aoRT.texture }, uTexel: { value: new THREE.Vector2() }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uSunVis: { value: 0 }, uAspect: { value: 1 }, uAo: { value: q.ao ? 0.92 : 0 }, uRays: { value: q.rays ? 0.2 : 0 } }, vertexShader: QUAD_VS, fragmentShader: MIX_FS, depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.aoMat); this.v = new THREE.Vector3(); this.f = new THREE.Vector3();
    // With a depth buffer to read, smoke and sparks are not drawn with the world but here, on top of the finished picture
    // and in the same draw as the composite (gfx.fxScene: the composite as a screen-filling triangle, then the particles).
    // They can then look the scene's depth up for themselves and fade out where they meet a surface (gfx.fxSoft, fx.js).
    if (gfx.fxScene) {
      const tri = new THREE.BufferGeometry();
      tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3)); tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
      const m = new THREE.Mesh(tri, this.mixMat); m.frustumCulled = false; m.renderOrder = -1000;
      gfx.fxScene.add(m);
    }
    this.setSize(w, h);
  }
  setSize(w, h) { const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1); this.aoRT.setSize(hw, hh); this.aoMat.uniforms.uTexel.value.set(1 / hw, 1 / hh); this.mixMat.uniforms.uTexel.value.set(1 / hw, 1 / hh); this.mixMat.uniforms.uAspect.value = w / h; }
  render(renderer, writeBuffer, readBuffer) {
    const cam = this.gfx.camera, A = this.aoMat.uniforms, M = this.mixMat.uniforms;
    if (this.q.ao && readBuffer.depthTexture) {
      A.tDepth.value = readBuffer.depthTexture; A.uProj.value.copy(cam.projectionMatrix); A.uProjInv.value.copy(cam.projectionMatrixInverse);
      renderer.setRenderTarget(this.aoRT); this.quad.material = this.aoMat; this.quad.render(renderer);
    }
    const sd = this.gfx.sunDir;
    if (sd && this.q.rays) {
      cam.getWorldDirection(this.f); const facing = this.f.dot(sd);
      this.v.copy(cam.position).addScaledVector(sd, 1000).project(cam);
      M.uSun.value.set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5); M.uSunVis.value = THREE.MathUtils.smoothstep(facing, 0.05, 0.45) * (this.gfx.rayGain ?? 1);
    }
    M.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    const fx = this.gfx.fxScene && readBuffer.depthTexture ? this.gfx.fxSoft : null;
    if (fx) {
      fx.tDepth.value = readBuffer.depthTexture; fx.uRes.value.set(1 / readBuffer.width, 1 / readBuffer.height); fx.uNF.value.set(cam.near, cam.far);
      renderer.render(this.gfx.fxScene, cam);
    } else { this.quad.material = this.mixMat; this.quad.render(renderer); }
  }
}

// Final grade applied in display space (after tone mapping): FXAA-lite sharpening is skipped, MSAA handles edges.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uDamage: { value: 0 }, uDash: { value: 0 }, uDesat: { value: 0 }, uLens: { value: 0 }, uAspect: { value: 1 }, uTexel: { value: new THREE.Vector2(1 / 1920, 1 / 1080) } },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uDamage, uDash, uDesat, uLens, uAspect; uniform vec2 uTexel; varying vec2 vUv;   // uLens: 0 = clean picture (comfort default), 1 = lens artefacts
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; float r2 = dot(c * vec2(uAspect, 1.0), c * vec2(uAspect, 1.0));
      vec3 col;
      if (uDash > 0.01) {                               // radial speed blur for the dash
        col = vec3(0.0);
        for (int i = 0; i < 8; i++) { float k = 1.0 - uDash * 0.035 * float(i) * smoothstep(0.02, 0.5, r2); col += texture2D(tDiffuse, 0.5 + c * k).rgb; }
        col /= 8.0;
      } else {
        float ca = 0.0022 * r2 * uLens;           // lens chromatic aberration toward the edges (off unless the lens filter is on: fringing in the periphery strains the eyes)
        col = vec3(texture2D(tDiffuse, 0.5 + c * (1.0 + ca)).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, 0.5 + c * (1.0 - ca)).b);
      }
      vec3 nb = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb + texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
      col = max(col + (col - nb * 0.25) * 0.24, 0.0);   // contrast-adaptive style sharpening
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, vec3(l), uDesat);
      col = mix(vec3(l), col, 1.02);                    // saturation
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.18);   // filmic S-curve
      col *= mix(vec3(0.93, 1.0, 1.08), mix(vec3(1.07, 1.0, 0.92), vec3(1.0, 0.97, 0.92), smoothstep(0.72, 1.0, l)), smoothstep(0.08, 0.7, l));   // split toning: teal shadows, warm highlights (the brightest tones are warmed without being pushed past white)
      col *= 1.0 - smoothstep(0.22, 1.05, r2) * mix(0.28, 0.55, uLens);   // vignette
      col = mix(col, vec3(0.55, 0.04, 0.02), uDamage * smoothstep(0.12, 0.75, r2) * 0.6);
      col += (hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 100.0 * uLens) - 0.5) * mix(0.004, 0.022, uLens);   // film grain (lens filter off: a still, 1-LSB dither against banding instead of crawling noise)
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Gfx {
  constructor(canvas, qualityName) {
    this.qualityName = QUALITY[qualityName] ? qualityName : 'high';
    const q = (this.q = QUALITY[this.qualityName]);
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false }));
    r.setPixelRatio(this.pixelRatioFor(window.innerWidth, window.innerHeight));
    // a GPU reset must not take the page down: three re-creates its resources on restore, we just stop drawing in between
    this.lost = false; this.lostCount = 0; this.onContextLost = null; this.onContextRestored = null;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.lostCount++; if (this.onContextLost) this.onContextLost(); });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.resize(); if (this.onContextRestored) this.onContextRestored(); });
    try { const gl = r.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); this.gpuName = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch { this.gpuName = ''; }
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.6;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.info.autoReset = false;
    this.maxAniso = r.capabilities.getMaxAnisotropy();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.12, q.viewDist);
    this.camera.rotation.order = 'YXZ';
    // first-person weapon is drawn in its own scene/camera so it never clips into walls and keeps a fixed FOV
    this.viewScene = new THREE.Scene();
    this.viewCamera = new THREE.PerspectiveCamera(52, 1, 0.085, 10);
    this.viewCamera.rotation.order = 'YXZ';

    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: q.msaa });
    if (q.ao) { rt.depthTexture = new THREE.DepthTexture(size.x, size.y); rt.depthTexture.type = THREE.UnsignedIntType; }
    const c = (this.composer = new EffectComposer(r, rt));
    c.addPass(new RenderPass(this.scene, this.camera));
    if (q.ao) {      // particles get a scene of their own and the world's depth to read (soft edges): see AtmoPass and gfx/fx.js
      this.fxScene = new THREE.Scene();
      this.fxSoft = { tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNF: { value: new THREE.Vector2(0.12, q.viewDist) } };
    }
    if (q.ao || q.rays) { this.atmo = new AtmoPass(this, q, size.x, size.y); c.addPass(this.atmo); }
    this.viewPass = new RenderPass(this.viewScene, this.viewCamera);
    this.viewPass.clear = false; this.viewPass.clearDepth = true;
    c.addPass(this.viewPass);
    if (q.bloom) {
      // Bloom is for what is clearly brighter than a sunlit white wall (threshold 2.2): the sun's glare, lamps, muzzle
      // flashes, glints on water. Its strength is set every frame by the environment (weaker by day, see environment.js).
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.07, 0, 2.2);
      // The stock filter passes a pixel's FULL value the moment it crosses the threshold, so whole sunlit walls and the
      // sky around a low sun became light sources and whited out the frame. Here a pixel only contributes what it has
      // above the threshold, and its value is capped first (the sky near the sun is tens of times brighter than the rest).
      const hp = this.bloom.materialHighPassFilter;
      hp.fragmentShader = hp.fragmentShader
        .replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv ); texel.rgb = min( texel.rgb, vec3( 4.0 ) );')
        .replace('gl_FragColor = mix( outputColor, texel, alpha );', 'gl_FragColor = vec4( texel.rgb * ( max( v - luminosityThreshold, 0.0 ) / max( v, 0.0001 ) ), 1.0 );');
      hp.needsUpdate = true;
      // keep the glow close to its source: the widest blur levels are what turned glare into a haze over the whole frame
      // (radius 0 above = these weights are used as they are, finest level first)
      this.bloom.compositeMaterial.uniforms.bloomFactors.value = [1.0, 0.75, 0.45, 0.22, 0.1];
      c.addPass(this.bloom);
    }
    c.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    c.addPass(this.grade);

    this.pacer = new FramePacer(this);     // frame-rate readout + dynamic resolution (comfort.js)
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // Render resolution = display scale x preset scale, clamped to the preset's pixel budget: the HDR multisampled targets
  // cost ~60 bytes per pixel, so an uncapped 4K / high-DPI (or fullscreen) canvas can exhaust GPU memory.
  pixelRatioFor(w, h) {
    const pr = Math.min(window.devicePixelRatio || 1, 2) * this.q.pixelRatio;
    return Math.min(pr, Math.sqrt(this.q.maxPixels / Math.max(1, w * h))) * (this.resScale || 1);
  }
  /** Dynamic resolution: k (0.55..1) scales the render resolution under the preset's own; the canvas keeps its size on screen. */
  setResScale(k) { if (k === this.resScale) return; this.resScale = k; this.resPending = true; }   // applied before the next frame is drawn: resizing right after a frame blanks the frame that is about to be shown

  resize() {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(this.pixelRatioFor(w, h));
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.camera.aspect = this.viewCamera.aspect = w / h;
    this.camera.updateProjectionMatrix(); this.viewCamera.updateProjectionMatrix();
    this.grade.uniforms.uAspect.value = w / h;
    const db = this.renderer.getDrawingBufferSize(new THREE.Vector2()); this.grade.uniforms.uTexel.value.set(1 / db.x, 1 / db.y);
  }

  render(dt, time) {
    if (this.lost) return;
    if (this.resPending) { this.resPending = false; this.resize(); }
    this.grade.uniforms.uTime.value = time; this.grade.uniforms.uLens.value = comfort.lens;
    this.renderer.info.reset();
    this.pacer.begin();
    this.composer.render(dt);
    this.pacer.end();
  }
}
