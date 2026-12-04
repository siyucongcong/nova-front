// The lobby's backdrop: one key-art picture per battlefield, kept alive by a small fragment shader.
//
// Nothing of the 3D battlefield is loaded for the lobby any more: picking another battlefield only cross-fades two pictures
// (instant), and the scene itself is built when a battle is entered (main.js loadWorld).
//
// Each battlefield has three files in /assets/promo/:
//   <id>.jpg     the picture (16:9): a still taken in the game itself, at the 'high' quality (see README, 大厅背景)
//   <id>_d.png   a small data map: R = nearness (1 near … 0 sky), G = water, B = lights (lit windows, lamps, their reflections)
//   <id>_t.jpg   thumbnail for the battlefield picker
//
// What moves, all of it slow and small (the player gets motion-sick — see comfort.js; nothing here pans, zooms or shakes):
//   haze drifting through the distance · clouds wafting · stars twinkling · ripples and glints on water · lit windows breathing ·
//   dust motes rising · one soft band of light passing now and then · a slight breathing of the exposure ·
//   a few pixels of depth parallax that follow the pointer (off with the system's "reduce motion").
//
// Without WebGL the two <div> layers underneath show the same pictures, still, with the same cross-fade.
import { MAPS } from '/shared/config.js';

const V = '?v=2';                                  // bump when a picture is replaced (assets are cached for an hour)
// hor: height of the horizon / waterline in the picture (0 bottom … 1 top) · fog/mote/sweep: colours · amounts are 0…1
// sky: how much the clouds drift · stars: how much the bright points in the sky twinkle
// The two pictures are meant to differ: the village at sunrise (clouds drift, pollen, a passing sunbeam), the Bund at night
// (lit windows, the river, stars).
export const PROMO = {
  village: { hor: 0.52, anchor: 0.7, fog: [0.9, 0.86, 0.78], haze: 0.2, water: 0.0, lights: 0.0, sky: 1.0, stars: 0.0, mote: [1.0, 0.96, 0.8], motes: 0.5, sweep: [0.55, 0.5, 0.4] },
  bund: { hor: 0.43, anchor: 0.7, fog: [0.34, 0.42, 0.62], haze: 0.22, water: 0.35, lights: 1.0, sky: 0.0, stars: 1.0, mote: [1.0, 0.8, 0.5], motes: 0.18, sweep: [0.7, 0.82, 1.0] },
};
for (const id of Object.keys(PROMO)) Object.assign(PROMO[id], { img: `/assets/promo/${id}.jpg${V}`, data: `/assets/promo/${id}_d.png${V}`, thumb: `/assets/promo/${id}_t.jpg${V}` });
export const promoOf = (id) => PROMO[id] || PROMO.village;

const VS = 'attribute vec2 p; varying vec2 vUv; void main() { vUv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';
const FS = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uImg0, uDat0, uImg1, uDat1;
uniform float uMix, uTime, uAspect;
uniform vec4 uMap0, uMap1;          // picture uv = vUv * xy + zw  (object-fit: cover)
uniform vec2 uPar;                  // pointer parallax, in picture uv
uniform vec3 uFog0, uFog1, uMote0, uMote1, uSweep0, uSweep1;
uniform vec4 uFx0, uFx1;            // haze, water, lights, motes
uniform vec3 uEnv0, uEnv1;          // horizon, cloud drift, star twinkle

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 hash2(vec2 p) { float n = hash(p); return vec2(n, hash(p + n + 17.17)); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }

vec3 scene(sampler2D img, sampler2D dat, vec4 map, vec3 fogC, vec4 fx, vec3 env) {
  float hor = env.x;
  vec2 uv = vUv * map.xy + map.zw;
  float t = uTime;
  vec3 d = texture2D(dat, uv).rgb;
  // depth parallax: what is near follows the pointer a touch more than what is far
  uv += uPar * (d.r - 0.3);
  d = texture2D(dat, uv).rgb;
  float far = 1.0 - d.r, sky = smoothstep(0.045, 0.0, d.r);
  vec2 q = uv;
  // clouds waft: a very slow flow in the sky
  vec2 flow = vec2(fbm(uv * 3.2 + vec2(t * 0.021, 3.0)), fbm(uv * 3.2 + vec2(7.0, -t * 0.017))) - 0.5;
  vec2 qs = uv + flow * 0.012 * sky * env.y * smoothstep(hor + 0.1, hor + 0.2, uv.y);      // (not along the skyline: a far tree line reads as sky in the data map)
  q = mix(uv, qs, smoothstep(0.045, 0.0, texture2D(dat, qs).r));      // (only sky is moved, and only sky is fetched: roof lines and ridges stay put)
  // water: ripples that get finer toward the horizon, and they only shift the picture by a pixel or two
  float w = d.g * fx.y;
  if (w > 0.002) {
    float z = 1.0 / (max(hor - uv.y, 0.0) + 0.07);
    float ph = z * 9.0 + sin(uv.x * 26.0 * (0.3 + z * 0.12) + t * 0.5) * 1.3;
    float calm = smoothstep(0.0, 0.14, hor - uv.y);       // (far water: the ripples are finer than a pixel there, leave it be)
    q.y += sin(ph + t * 0.9) * 0.0017 * w * calm;
    q.x += cos(ph * 0.7 - t * 0.6) * 0.0011 * w * calm;
  }
  vec3 c = texture2D(img, q).rgb;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  if (w > 0.002) {                     // glints: the bright reflections twinkle
    float z = 1.0 / (max(hor - uv.y, 0.0) + 0.07);
    float g = vnoise(vec2(uv.x * 190.0 / (0.6 + z * 0.1), z * 26.0 - t * 0.4));
    c += c * w * smoothstep(0.6, 0.95, g) * smoothstep(0.18, 0.6, lum) * 0.2;
  }
  // stars twinkle, each on its own (only the bright points of the sky)
  if (env.z > 0.0) {
    vec2 sc = floor(uv * vec2(256.0, 144.0)); float sr = hash(sc);
    c *= 1.0 + sky * env.z * smoothstep(hor + 0.03, hor + 0.1, uv.y) * smoothstep(0.22, 0.5, lum) * 0.45 * sin(t * (0.8 + 2.2 * sr) + sr * 50.0);
  }
  // lit windows and lamps breathe, each on its own
  float cell = vnoise(floor(uv * vec2(170.0, 96.0)) * 0.73 + t * 0.22);
  c *= 1.0 + d.b * fx.z * ((cell - 0.5) * 0.3 + 0.04 * sin(t * 0.7 + uv.x * 9.0));
  // haze drifting through the distance, thickest along the horizon
  float band = exp(-abs(uv.y - hor - 0.03) * 5.5);
  float hz = fbm(vec2(uv.x * 2.6 + t * 0.013, uv.y * 5.0 - t * 0.004)) * fbm(vec2(uv.x * 1.3 - t * 0.008, uv.y * 2.4 + 4.0));
  float haze = fx.x * smoothstep(0.08, 0.5, hz) * (0.25 + 0.75 * band) * smoothstep(0.3, 0.8, far) * (1.0 - 0.6 * sky);
  c = mix(c, fogC * (0.35 + 0.65 * lum + 0.2), clamp(haze, 0.0, 0.6));
  return c;
}

// embers / dust: a few soft points per layer, rising slowly
float motes(vec2 uv, float scale, float speed, float seed, float soft) {
  vec2 g = uv * vec2(uAspect, 1.0) * scale;
  g.y -= uTime * speed; g.x += uTime * speed * 0.35 + sin(uTime * 0.11 + seed) * 0.25;
  vec2 id = floor(g), f = fract(g);
  vec2 r = hash2(id + seed);
  if (r.x > 0.42) return 0.0;
  vec2 c = 0.3 + 0.4 * hash2(id + seed + 5.3) + 0.09 * vec2(sin(uTime * (0.3 + r.y) + r.y * 40.0), cos(uTime * (0.25 + r.x) + r.x * 31.0));
  float size = mix(0.022, 0.06, r.y * r.y) * soft;
  float tw = 0.5 + 0.5 * sin(uTime * (0.6 + 1.6 * r.y) + r.x * 50.0);
  return smoothstep(size, size * 0.15, length(f - c)) * tw;
}

void main() {
  vec3 c = scene(uImg0, uDat0, uMap0, uFog0, uFx0, uEnv0);
  float m = 0.0;
  if (uMix > 0.0) {                    // changing battlefield: a quick dissolve with a soft, uneven edge
    m = smoothstep(0.0, 1.0, clamp(uMix * 1.4 - 0.4 * vnoise(vUv * vec2(uAspect, 1.0) * 2.5), 0.0, 1.0));
    c = mix(c, scene(uImg1, uDat1, uMap1, uFog1, uFx1, uEnv1), m);
  }
  vec3 moteC = mix(uMote0, uMote1, m), sweepC = mix(uSweep0, uSweep1, m);
  float moteA = mix(uFx0.w, uFx1.w, m);
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  // one soft band of light crossing the picture now and then
  float sp = fract(uTime / 19.0) * 2.6 - 0.8, sx = vUv.x + (vUv.y - 0.5) * 0.35;
  float sweep = smoothstep(0.22, 0.0, abs(sx - sp)) * smoothstep(0.0, 0.1, fract(uTime / 19.0)) * smoothstep(1.0, 0.85, fract(uTime / 19.0));
  c += c * sweepC * sweep * (0.03 + 0.09 * lum);
  // embers
  float e = motes(vUv, 9.0, 0.045, 1.0, 0.7) + 0.55 * motes(vUv + 3.1, 5.0, 0.03, 7.0, 1.6) + 0.8 * motes(vUv + 9.7, 15.0, 0.06, 13.0, 0.5);
  c += moteC * e * moteA * 0.85 * smoothstep(1.05, 0.25, vUv.y);
  // exposure and colour temperature breathe a little
  c *= 1.0 + 0.03 * sin(uTime * 0.42);
  c.r *= 1.0 + 0.012 * sin(uTime * 0.27 + 1.0); c.b *= 1.0 - 0.012 * sin(uTime * 0.27 + 1.0);
  // vignette
  vec2 v = vUv - 0.5; c *= 1.0 - dot(v, v) * 0.55;
  gl_FragColor = vec4(c, 1.0);
}`;

const FADE = 0.55;                      // seconds for a change of battlefield

export class Backdrop {
  /** host: the element the layers go into (#lobby-bg) · id: the battlefield shown first · cap: where its name is written */
  constructor(host, id, cap) {
    this.host = host; this.cur = PROMO[id] ? id : 'village'; this.next = null; this.mix = 0; this.active = false;
    this.tex = {}; this.loading = {}; this.gl = null; this.canvas = null; this.raf = 0; this.last = 0; this.t0 = performance.now();
    this.par = [0, 0]; this.parTo = [0, 0];
    this.still = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    // the still pictures underneath (shown at once, and all there is without WebGL)
    this.layers = [document.createElement('div'), document.createElement('div')];
    for (const l of this.layers) { l.className = 'lbg-still'; host.appendChild(l); }
    this.top = 0; this._still(this.cur, true);
    this.veil = document.createElement('div'); this.veil.className = 'lbg-veil'; host.appendChild(this.veil);
    this.caption = cap || null; this._caption(this.cur);
    this._move = (e) => { this.parTo[0] = (e.clientX / innerWidth - 0.5) * 2; this.parTo[1] = (e.clientY / innerHeight - 0.5) * 2; };
    this._frame = this._frame.bind(this);
    for (const k of Object.keys(PROMO)) { const im = new Image(); im.src = PROMO[k].img; }      // all pictures in the cache: a change is instant
  }

  /** show another battlefield (cross-fade) */
  show(id) {
    if (!PROMO[id] || id === (this.next || this.cur)) return;
    if (this.next) { this.cur = this.next; this.next = null; this.mix = 0; }      // (a change in mid-fade: finish it and go on)
    this._still(id); this._caption(id);
    this.next = id; this.mix = 0; this._load(id);
  }

  /** the lobby is on screen (or not): nothing is drawn, and no video memory is held, while a battle is on */
  setActive(on) {
    if (on === this.active) return;
    this.active = on;
    if (on) { this._start(); window.addEventListener('pointermove', this._move, { passive: true }); }
    else { window.removeEventListener('pointermove', this._move); cancelAnimationFrame(this.raf); this.raf = 0; this._release(); }
  }

  // ---- the still layers and the caption
  _still(id, first) {
    const a = this.layers[this.top], b = this.layers[1 - this.top], P = promoOf(id);
    const set = (l) => { l.style.backgroundImage = `url("${P.img}")`; l.style.backgroundPosition = `${P.anchor * 100}% 50%`; };
    if (first) { set(a); a.classList.add('on'); return; }
    set(b); b.classList.add('on'); a.classList.remove('on'); this.top = 1 - this.top;
  }
  _caption(id) {
    const m = MAPS[id] || {}, n = Object.keys(MAPS).indexOf(id) + 1, c = this.caption;
    if (!c) return;
    c.classList.remove('on'); void c.offsetWidth;
    c.innerHTML = `<small>BATTLEFIELD 0${n} // 战场</small><b>${m.name || id}</b><span>${m.sub || ''}</span>`;
    c.classList.add('on');
  }

  // ---- WebGL
  _start() {
    if (this.gl || this.failed) { if (this.gl && !this.raf) this.raf = requestAnimationFrame(this._frame); return; }
    const c = document.createElement('canvas'); c.className = 'lbg-gl';
    let gl = null;
    try { gl = c.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power', preserveDrawingBuffer: false }); } catch { /* no WebGL: the stills stay */ }
    if (!gl) { this.failed = true; return; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    try {
      const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      gl.useProgram(pr);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      this.u = {}; for (const n of ['uImg0', 'uDat0', 'uImg1', 'uDat1', 'uMix', 'uTime', 'uAspect', 'uMap0', 'uMap1', 'uPar', 'uFog0', 'uFog1', 'uMote0', 'uMote1', 'uSweep0', 'uSweep1', 'uFx0', 'uFx1', 'uEnv0', 'uEnv1']) this.u[n] = gl.getUniformLocation(pr, n);
      gl.uniform1i(this.u.uImg0, 0); gl.uniform1i(this.u.uDat0, 1); gl.uniform1i(this.u.uImg1, 2); gl.uniform1i(this.u.uDat1, 3);
    } catch (e) { console.warn('[backdrop] shader:', e && e.message); this.failed = true; return; }
    c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this._release(true); });
    this.gl = gl; this.canvas = c; this.host.insertBefore(c, this.veil);
    this._load(this.cur); if (this.next) this._load(this.next);
    for (const k of Object.keys(PROMO)) if (k !== this.cur) setTimeout(() => this._load(k), 400);       // the others right behind: switching never waits
    if (!this.raf) this.raf = requestAnimationFrame(this._frame);
  }
  _release(lost) {
    const gl = this.gl; if (!gl) return;
    cancelAnimationFrame(this.raf); this.raf = 0;
    if (!lost) { for (const t of Object.values(this.tex)) { gl.deleteTexture(t.img); gl.deleteTexture(t.dat); } const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
    this.tex = {}; this.loading = {}; this.gl = null;
    if (this.canvas) this.canvas.remove(); this.canvas = null;
    if (this.next) { this.cur = this.next; this.next = null; this.mix = 0; }
    if (lost && this.active) setTimeout(() => { if (this.active) this._start(); }, 1500);
  }
  _load(id) {
    const gl = this.gl; if (!gl || this.tex[id] || this.loading[id]) return;
    this.loading[id] = true;
    const P = PROMO[id], get = (src) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
    Promise.all([get(P.img), get(P.data)]).then(([img, dat]) => {
      if (this.gl !== gl) return;
      const up = (im) => {
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
      };
      this.tex[id] = { img: up(img), dat: up(dat), aspect: img.naturalWidth / img.naturalHeight };
    }).catch(() => { /* a picture is missing: the still layer (or the dark page) stays */ }).finally(() => { this.loading[id] = false; });
  }
  /** object-fit: cover, with a little room around for the parallax */
  _map(id, aspect) {
    const P = PROMO[id], ia = this.tex[id].aspect, zoom = 0.985;
    let sx = zoom, sy = zoom;
    if (aspect > ia) sy *= ia / aspect; else sx *= aspect / ia;
    return [sx, sy, (1 - sx) * P.anchor, (1 - sy) * 0.5];
  }
  _frame(now) {
    this.raf = this.active ? requestAnimationFrame(this._frame) : 0;
    const gl = this.gl; if (!gl || document.hidden) return;
    if (now - this.last < 30) return;                                  // about 30 pictures a second is plenty for something this slow
    const dt = Math.min(0.25, (now - this.last) / 1000); this.last = now;
    const a = this.tex[this.cur]; if (!a) return;
    const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 1.5), cw = c.clientWidth || innerWidth, ch = c.clientHeight || innerHeight;
    const k = Math.min(1, 1920 / (cw * dpr)), W = Math.max(2, Math.round(cw * dpr * k)), H = Math.max(2, Math.round(ch * dpr * k));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; gl.viewport(0, 0, W, H); }
    let b = this.next ? this.tex[this.next] : null;
    if (b) { this.mix = Math.min(1, this.mix + dt / FADE); if (this.mix >= 1) { this.cur = this.next; this.next = null; this.mix = 0; b = null; } }
    const id0 = this.cur, id1 = b ? this.next : this.cur, P0 = PROMO[id0], P1 = PROMO[id1], t0 = this.tex[id0], t1 = this.tex[id1], u = this.u, asp = W / H;
    const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
    bind(0, t0.img); bind(1, t0.dat); bind(2, t1.img); bind(3, t1.dat);
    // the pointer: eased, and a few pixels at most
    const amp = this.still ? 0 : 0.0045, e = 1 - Math.exp(-dt * 3);
    this.par[0] += (this.parTo[0] - this.par[0]) * e; this.par[1] += (this.parTo[1] - this.par[1]) * e;
    gl.uniform2f(u.uPar, -this.par[0] * amp, this.par[1] * amp * 0.6);
    gl.uniform1f(u.uMix, b ? this.mix : 0); gl.uniform1f(u.uTime, this.still ? 0 : ((now - this.t0) / 1000) % 3600); gl.uniform1f(u.uAspect, asp);
    gl.uniform4fv(u.uMap0, this._map(id0, asp)); gl.uniform4fv(u.uMap1, this._map(id1, asp));
    gl.uniform3fv(u.uFog0, P0.fog); gl.uniform3fv(u.uFog1, P1.fog); gl.uniform3fv(u.uMote0, P0.mote); gl.uniform3fv(u.uMote1, P1.mote); gl.uniform3fv(u.uSweep0, P0.sweep); gl.uniform3fv(u.uSweep1, P1.sweep);
    gl.uniform4f(u.uFx0, P0.haze, P0.water, P0.lights, P0.motes); gl.uniform4f(u.uFx1, P1.haze, P1.water, P1.lights, P1.motes);
    gl.uniform3f(u.uEnv0, P0.hor, P0.sky, P0.stars); gl.uniform3f(u.uEnv1, P1.hor, P1.sky, P1.stars);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!c.classList.contains('on')) c.classList.add('on');
  }
}
