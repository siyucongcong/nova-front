// First-person view: the detailed AR-7, the Vanguard's own arms (taken from the character model, frozen in the mocap
// aiming grip and carried rigidly with the weapon) and the hex energy shield. Rendered in its own scene over the world.
// The other heroes use the same class with their own weapon, arms and hand weapon (the `opt` argument; what each adds on
// top — a bolt to work, barrels to spin, a second pistol — is in heroview.js).
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { damp, lerp, clamp } from '/shared/util.js';
import { buildRifle, RIFLE, merge, prof, box, rbox } from './weapons.js';
import { poseShieldArm } from './characters.js';
import { comfort } from '../comfort.js';

const GLOW = [0x39b8ff, 0xff5a36];
const SIGHT_Y = RIFLE.sightY;

const SHIELD_FRAG = /* glsl */`
uniform float uTime, uHit, uEnergy; uniform vec3 uColor; varying vec2 vUv;
float hexDist(vec2 p){ p = abs(p); return max(dot(p, vec2(0.5, 0.8660254)), p.x); }
vec4 hexCoords(vec2 uv){ vec2 r = vec2(1.0, 1.7320508), h = r * 0.5; vec2 a = mod(uv, r) - h, b = mod(uv - h, r) - h; vec2 gv = dot(a, a) < dot(b, b) ? a : b; return vec4(gv, uv - gv); }
void main(){
  vec2 p = (vUv - 0.5) * 2.0; float d = hexDist(p.yx);
  if (d > 0.985) discard;
  vec4 hc = hexCoords(p * 6.5);
  float line = smoothstep(0.07, 0.0, 0.5 - hexDist(hc.xy));
  float rim = smoothstep(0.8, 0.985, d);
  float pulse = 0.5 + 0.5 * sin(uTime * 3.0 - length(hc.zw) * 1.4);
  float ripple = uHit * smoothstep(0.3, 0.0, abs(length(p) - (1.0 - uHit) * 1.3));
  float a = (0.07 + line * 0.3 * (0.55 + 0.45 * pulse) + rim * 0.7 + ripple + uHit * 0.12) * mix(0.3, 1.0, uEnergy);
  gl_FragColor = vec4(uColor * (0.7 + line + rim * 1.5 + ripple * 2.5) * a, 1.0);
}`;

// Split a skinned character into left-arm / right-arm meshes (triangles whose vertices follow that arm's bones).
export function armMeshes(root) {
  const out = { Left: [], Right: [] }, src = [];
  root.traverse((o) => { if (o.isSkinnedMesh) src.push(o); });
  for (const m of src) {
    m.visible = false;
    if (m.userData.lod !== 0) continue;
    const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, idx = g.index.array, names = m.skeleton.bones.map((b) => b.name);
    if (!g.userData.armSide) {
      const side = new Uint8Array(si.count);
      for (let v = 0; v < si.count; v++) {
        let best = 0, bw = -1;
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > bw) { bw = w; best = si.getComponent(v, k); } }
        const n = names[best] || '';
        side[v] = /Left(ForeArm|Hand)/.test(n) ? 1 : /Right(ForeArm|Hand)/.test(n) ? 2 : 0;
      }
      const L = [], R = [];
      for (let i = 0; i < idx.length; i += 3) { const a = side[idx[i]], b = side[idx[i + 1]], c = side[idx[i + 2]]; if (a === 1 && b === 1 && c === 1) L.push(idx[i], idx[i + 1], idx[i + 2]); else if (a === 2 && b === 2 && c === 2) R.push(idx[i], idx[i + 1], idx[i + 2]); }
      g.userData.armSide = { Left: L, Right: R };
    }
    for (const s of ['Left', 'Right']) {
      if (!g.userData.armSide[s].length) continue;
      const ng = new THREE.BufferGeometry(); for (const k in g.attributes) ng.setAttribute(k, g.attributes[k]); ng.setIndex(g.userData.armSide[s]);
      const sm = new THREE.SkinnedMesh(ng, m.material); sm.userData.src = m.userData.src || m.material; sm.frustumCulled = false; sm.bind(m.skeleton, m.bindMatrix);
      m.parent.add(sm); out[s].push(sm);
    }
  }
  return out;
}

export class ViewModel {
  // opt (all optional): tpl — the character template the arms are taken from; gun — { part: [{ geometry, material }] } and
  // G — its reference points (GUNS in heroassets.js); melee — the parts of the hand weapon that replaces the knife, with
  // meleeGrip — how far behind its origin the fist closes on it; noShield; flashS — size of the muzzle flash
  constructor(gfx, T, team, chars, opt = {}) {
    this.gfx = gfx;
    const G = opt.G || null;
    this.muzzleP = G ? G.muzzle : RIFLE.muzzle; this.ejectP = G ? G.eject : RIFLE.eject; this.sightY = G ? G.sightY : SIGHT_Y;
    this.hipP = G ? G.hip : [0.105, -0.125, -0.34]; this.adsP = G ? G.ads : [0, -SIGHT_Y, -0.165]; this.kickK = G ? G.kick : 1; this.lOff = G ? G.left : new THREE.Vector3();
    this.flashS = opt.flashS || 1; this.kGrip = opt.meleeGrip ?? 0.06;
    const metal = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.46, metalness: 0.6, envMapIntensity: 0.55, normalMap: T.paint.normalMap, normalScale: new THREE.Vector2(0.2, 0.2) });
    const poly = new THREE.MeshStandardMaterial({ color: 0x0d0e0f, roughness: 0.74, metalness: 0.05, envMapIntensity: 0.35, normalMap: T.fabric.normalMap, normalScale: new THREE.Vector2(0.3, 0.3) });
    const steel = new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 0.36, metalness: 0.85, envMapIntensity: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9 });
    const glowM = new THREE.MeshBasicMaterial({ color: new THREE.Color(GLOW[team]).multiplyScalar(2.2) });
    this.root = new THREE.Group(); gfx.viewScene.add(this.root);       // follows camera orientation
    const gun = (this.gun = new THREE.Group()); this.root.add(gun);
    const add = (parent, geo, mat) => { const m = new THREE.Mesh(geo, mat); parent.add(m); return m; };

    this.mag = new THREE.Group(); gun.add(this.mag); this.parts = { mag: this.mag };       // parts that move on their own, by name
    if (opt.gun) {
      for (const name in opt.gun) {
        const grp = name === 'mag' ? this.mag : name === 'body' ? gun : (this.parts[name] = new THREE.Group());
        if (grp !== gun && grp !== this.mag) gun.add(grp);
        for (const p of opt.gun[name]) { if (p.pivot) grp.position.copy(p.pivot); add(grp, p.geometry, p.material); }
      }
    } else if (chars.rifle) { for (const p of chars.rifle.fp.body) add(gun, p.geometry, p.material); for (const p of chars.rifle.fp.mag) add(this.mag, p.geometry, p.material); }
    else { const G = buildRifle(true); add(gun, G.metal, metal); add(gun, G.steel, steel); add(gun, G.dark, dark); add(gun, G.poly, poly); }
    if (!opt.gun) {      // the AR-7's red dot
      const lens = add(gun, new THREE.PlaneGeometry(0.031, 0.0225).translate(0, SIGHT_Y, RIFLE.sightZ - 0.012), new THREE.MeshStandardMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.08, roughness: 0.05, metalness: 0.9, depthWrite: false }));
      lens.renderOrder = 1;
      this.reticle = add(gun, new THREE.PlaneGeometry(0.017, 0.017).translate(0, SIGHT_Y, RIFLE.sightZ), new THREE.MeshBasicMaterial({ map: T.reticle, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(2.6, 2.6, 2.6) }));
      this.reticle.renderOrder = 2;
    }
    // muzzle flash
    this.flash = new THREE.Group(); this.flash.position.copy(this.muzzleP); this.flash.position.z -= 0.03; gun.add(this.flash);
    const fm = new THREE.MeshBasicMaterial({ map: T.particles, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, color: new THREE.Color(3.2, 2.2, 1.1) });
    const fg = new THREE.PlaneGeometry(0.26, 0.26); const uv = fg.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, 0.5 + uv.getX(i) * 0.5, 0.5 + uv.getY(i) * 0.5);
    add(this.flash, fg, fm); add(this.flash, fg.clone().rotateY(Math.PI / 2), fm); add(this.flash, fg.clone().rotateX(Math.PI / 2).scale(0.6, 1, 0.6).translate(0, 0, -0.06), fm);
    this.flash.visible = false;
    this.flashLight = new THREE.PointLight(0xffb060, 0, 3, 2); this.flashLight.position.set(this.muzzleP.x, this.muzzleP.y + 0.04, this.muzzleP.z - 0.08); gun.add(this.flashLight);

    // ---- arms: the hero model's own arms in the mocap aiming grip, rigid with the rifle
    const tpl = (this.tpl = opt.tpl || chars.vanguard), mats = tpl.teamMats[team];
    const pose = (root) => { const mx = new THREE.AnimationMixer(root); mx.clipAction(tpl.rifleIdle || tpl.clips.get('idle_aiming')).play(); mx.setTime(0.01); };
    this._pose = pose; this._dress = (root) => dress(root);
    const dress = (root) => root.traverse((o) => { if (o.isSkinnedMesh && o.userData.src) o.material = mats.get(o.userData.src) || o.material; });
    const body = SkeletonUtils.clone(tpl.scene); pose(body);
    this.leftArm = armMeshes(body, tpl).Left; dress(body);
    body.matrixAutoUpdate = false; body.matrix.copy(tpl.rifleModel).invert(); gun.add(body);
    this.lArm = body.getObjectByName('mixamorigLeftArm'); this.lArmQ = this.lArm.quaternion.clone();
    this.armBody = body;

    // ---- combat knife for the quick melee: lives in the support hand, hidden until V is pressed.
    // Knife space: blade toward -z, cutting edge toward -y, the grip is centred on (0, 0, 0.06).
    const kn = (this.knife = new THREE.Group()); kn.visible = false; gun.add(kn);
    const bladeM = new THREE.MeshStandardMaterial({ color: 0xa9b0b6, roughness: 0.36, metalness: 1, envMapIntensity: 0.85 });
    if (opt.melee) for (const p of opt.melee) add(kn, p.geometry, p.material);                               // the hero's own hand weapon
    else {
    add(kn, prof([[0.004, 0.013], [0.105, 0.013], [0.132, 0.008], [0.172, -0.004], [0.13, -0.014], [0.03, -0.017], [0.004, -0.012]], 0.0036, 0.0016), bladeM);
    add(kn, box(0.0008, 0.004, 0.085, 0, 0.006, -0.06), dark);                                             // fuller
    add(kn, merge([rbox(0.012, 0.05, 0.011, 0, -0.002, 0.002, 0.003), rbox(0.02, 0.022, 0.014, 0, 0, 0.118, 0.004)]), steel);   // guard, pommel
    add(kn, merge([rbox(0.021, 0.029, 0.104, 0, 0, 0.06, 0.008), ...[0.024, 0.045, 0.066, 0.087].map((z) => box(0.0225, 0.0305, 0.004, 0, 0, z))]), poly);
    }

    // brass
    this.brass = [];
    const bm = new THREE.MeshStandardMaterial({ color: 0xc9a14a, roughness: 0.35, metalness: 1 });
    for (let i = 0; i < 6; i++) { const m = add(this.root, new THREE.CylinderGeometry(0.004, 0.004, 0.022, 6), bm); m.visible = false; this.brass.push({ m, v: new THREE.Vector3(), t: 9 }); }

    // ---- energy shield, carried on a second copy of the left arm (the Vanguard's alone)
    this.shield = null;
    if (!opt.noShield) {
    const sh = (this.shield = new THREE.Group()); this.root.add(sh);
    this.shieldU = { uTime: { value: 0 }, uHit: { value: 0 }, uEnergy: { value: 1 }, uColor: { value: new THREE.Color(GLOW[team]) } };
    const plate = add(sh, new THREE.PlaneGeometry(0.8, 0.8), new THREE.ShaderMaterial({ uniforms: this.shieldU, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: SHIELD_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    plate.renderOrder = 5;
    const fr = [];
    for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3 + Math.PI / 6, r = 0.366; fr.push(new THREE.BoxGeometry(0.03, 0.016, 0.012).rotateZ(a + Math.PI / 2).translate(Math.cos(a) * r, Math.sin(a) * r, 0.004)); }
    fr.push(new THREE.CylinderGeometry(0.03, 0.038, 0.02, 6).rotateX(Math.PI / 2).translate(0, 0, 0.014));
    add(sh, merge(fr), metal);
    add(sh, new THREE.CylinderGeometry(0.014, 0.014, 0.024, 6).rotateX(Math.PI / 2).translate(0, 0, 0.014), glowM);
    const body2 = SkeletonUtils.clone(tpl.scene); pose(body2);
    for (const m of armMeshes(body2, tpl).Right) m.visible = false;
    dress(body2);
    const bones = {}; body2.traverse((o) => { if (o.isBone) bones[o.name.slice(9)] = o; });
    const hub = poseShieldArm(tpl, bones, body2, 0, 1, new THREE.Vector3());            // character-space point the shield hub sits on
    hub.addScaledVector(new THREE.Vector3(-0.86, 0.22, 0.46).normalize(), tpl.foreLen * 0.62);                // slide to the palm: the elbow ends up off-screen
    body2.matrixAutoUpdate = false; body2.matrix.makeRotationZ(0.62).multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeTranslation(-hub.x, -hub.y, -hub.z - 0.03)); sh.add(body2);
    }

    // state
    this.adsT = 0; this.sprintT = 0; this.shieldT = 0; this.bob = 0; this.kick = 0; this.kickV = 0; this.rollK = 0; this.yawK = 0; this.swayX = 0; this.swayY = 0; this.land = 0; this.flashT = 0; this.hit = 0; this.brassI = 0;
    this.tmp = new THREE.Vector3(); this.tmp2 = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.ax = new THREE.Vector3(1, 0, 0);
    this.q2 = new THREE.Quaternion(); this.q3 = new THREE.Quaternion(); this.q4 = new THREE.Quaternion(); this.tmp3 = new THREE.Vector3(); this.tmp4 = new THREE.Vector3(); this.az = new THREE.Vector3(0, 0, 1);
  }

  setVisible(v) { this.root.visible = v; }
  /** o.noBrass: the case stays in the gun for now (a bolt or a pump throws it out later, see brassOut) */
  fire(o) {
    this.kickV += 1.15 * this.kickK; this.rollK = (Math.random() - 0.5) * 0.05; this.yawK = (Math.random() - 0.5) * 0.02;
    this.flashT = 0.05; this.flash.rotation.z = Math.random() * 6.28; this.flash.scale.setScalar((0.75 + Math.random() * 0.6) * this.flashS);
    if (!o || !o.noBrass) this.brassOut();
  }
  brassOut() {
    const b = this.brass[this.brassI++ % this.brass.length];
    this.gun.localToWorld(b.m.position.copy(this.ejectP)); this.root.worldToLocal(b.m.position);
    b.v.set(1.1 + Math.random() * 0.7, 0.9 + Math.random() * 0.5, 0.2 + Math.random() * 0.3); b.t = 0; b.m.visible = true; b.m.rotation.set(Math.random() * 6, Math.random() * 6, 0);
  }
  dispose() { this.root.removeFromParent(); this.root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose(); }); if (this.shield) this.shield.children[0].material.dispose(); }
  shieldHit() { this.hit = 1; }
  landKick(v) { this.land = Math.min(0.06, v * 0.006); }

  // st: { ads, sprint, shield, speed, onGround, reload (0..1 or -1), vault (0..1 or -1), melee (0..1 or -1), dYaw, dPitch, energy, time }
  //     + from a hero's kit: gp — [x, y, z, rx, ry, rz] added to where the gun is held, lh — [x, y, z] added to where the
  //     support hand is (gun space), hideL — the support arm is busy elsewhere, k — whatever the hero's own view reads
  update(dt, st, camera) {
    const g = this.gun;
    this.root.quaternion.copy(camera.quaternion);
    this.gfx.viewCamera.quaternion.copy(camera.quaternion);
    this.adsT = damp(this.adsT, st.ads ? 1 : 0, 16, dt);
    this.sprintT = damp(this.sprintT, st.sprint ? 1 : 0, 10, dt);
    this.shieldT = damp(this.shieldT, st.shield ? 1 : 0, 14, dt);
    const moving = st.onGround ? Math.min(1, st.speed / 5) : 0;
    this.bob += dt * (st.sprint ? 12.5 : 9) * (0.25 + moving);
    const bobA = moving * lerp(1, 0.12, this.adsT) * (st.sprint ? 1.9 : 1) * comfort.weaponBob;
    const bx = Math.cos(this.bob * 0.5) * 0.0065 * bobA, by = -Math.abs(Math.sin(this.bob * 0.5)) * 0.008 * bobA + Math.sin(st.time * 1.4) * 0.0012 * (1 - this.adsT);
    // weapon sway lags behind the view
    this.swayX = damp(this.swayX, clamp(-st.dYaw * 1.6, -0.06, 0.06), 9, dt); this.swayY = damp(this.swayY, clamp(st.dPitch * 1.6, -0.05, 0.05), 9, dt);
    // recoil spring
    this.kickV += (-this.kick * 260 - this.kickV * 26) * dt; this.kick += this.kickV * dt;
    this.rollK = damp(this.rollK, 0, 12, dt); this.yawK = damp(this.yawK, 0, 12, dt); this.land = damp(this.land, 0, 9, dt);
    const seg = (p, a, b) => { const k = clamp((p - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
    const cant = st.reload >= 0 ? seg(st.reload, 0, 0.14) - seg(st.reload, 0.84, 1) : 0;      // how far the rifle is up in the reload position
    const a = this.adsT, s = this.sprintT * (1 - a) * (1 - cant), sh = this.shieldT;
    let px = lerp(this.hipP[0], this.adsP[0], a), py = lerp(this.hipP[1], this.adsP[1], a), pz = lerp(this.hipP[2], this.adsP[2], a);
    let rx = lerp(0.012, 0, a), ry = lerp(0.05, 0, a), rz = lerp(-0.03, 0, a);
    px += bx + this.swayX * 0.35 * (1 - a * 0.7) + s * -0.05 + sh * 0.06; py += by - this.land + this.swayY * 0.25 + s * -0.03 - sh * 0.1; pz += this.kick * (0.035 - a * 0.012) + s * 0.03;
    rx += this.kick * (0.045 - a * 0.022) + this.swayY * 0.6 + s * -0.22 - sh * 0.5; ry += this.swayX * 0.9 + this.yawK + s * 0.85 + sh * -0.15; rz += this.rollK + this.swayX * -0.8 + s * 0.2 + bx * 3;
    // reload. The rifle comes up into the workspace in front of the face — muzzle up and left, rolled so the magazine well turns
    // toward the support hand. That hand leaves the foregrip, cups the base of the magazine, strips it out along the well and drops
    // out of view with it, comes back up with a fresh one, pushes it home with the palm, and returns to the foregrip while the bolt
    // runs forward and the rifle levels out. Sound cues sit at 0.20 (out), 0.62 (in) and 0.82 (bolt).
    let hx = 0, hy = 0, hz = 0, hRoll = 0, mOut = 0, away = 0, magVis = true;
    if (st.reload >= 0) {
      const p = st.reload;
      px -= cant * 0.035; py += cant * 0.105; pz -= cant * 0.06; rx += cant * 0.29; ry += cant * 0.35; rz -= cant * 0.82;
      const toMag = seg(p, 0.07, 0.19) - seg(p, 0.72, 0.9);
      mOut = seg(p, 0.19, 0.25) - seg(p, 0.58, 0.64); away = seg(p, 0.24, 0.36) - seg(p, 0.46, 0.58);
      hRoll = cant * 0.72; hx = -0.011 * toMag; hy = -0.131 * toMag; hz = 0.137 * toMag; magVis = away < 0.985;
      const seat = Math.sin(seg(p, 0.62, 0.7) * Math.PI), bolt = Math.sin(seg(p, 0.82, 0.9) * Math.PI);
      py += seat * 0.011; rz -= seat * 0.035; rx += seat * 0.02 - bolt * 0.025; pz -= bolt * 0.007; rz += bolt * 0.03;
    }
    // climbing over something: support hand leaves the rifle for the edge, the rifle is carried up and across the body
    this.vaultT = damp(this.vaultT || 0, st.vault >= 0 ? Math.sin(Math.min(1, st.vault * 1.08) * Math.PI) : 0, st.vault >= 0 ? 22 : 9, dt);
    const vk = this.vaultT;
    if (vk > 0.001) { px += vk * 0.07; py -= vk * 0.085; pz += vk * 0.05; rx += vk * 0.5; ry += vk * 0.45; rz -= vk * 0.75; hx -= vk * 0.08; hy -= vk * 0.3; hz -= vk * 0.12; }
    // quick melee: the rifle drops low and right, out of the way of the knife hand
    if (st.melee >= 0) { const low = seg(st.melee, 0, 0.16) - seg(st.melee, 0.6, 1); px += low * 0.05; py -= low * 0.12; pz += low * 0.03; rx -= low * 0.2; ry -= low * 0.3; rz -= low * 0.32; }
    if (st.gp) { px += st.gp[0]; py += st.gp[1]; pz += st.gp[2]; rx += st.gp[3]; ry += st.gp[4]; rz += st.gp[5]; }
    if (st.lh) { hx += st.lh[0]; hy += st.lh[1]; hz += st.lh[2]; }
    hx += this.lOff.x; hy += this.lOff.y; hz += this.lOff.z;
    g.position.set(px, py, pz); g.rotation.set(rx, ry, rz);
    // magazine and support hand. The magazine slides along the well (gun -y), then travels with the hand in view space.
    const mv = this.tmp2.set(0, 0, 0);
    if (away > 0) mv.set(-0.05, -0.3, 0.1).multiplyScalar(away).applyQuaternion(this.q.copy(g.quaternion).invert());
    mv.y -= mOut * 0.085; mv.z -= mOut * 0.006;
    this.mag.position.copy(mv); this.mag.visible = magVis;
    if (!this.g2p) {                     // gun space -> the space the upper-arm bone lives in (constant: the arms are rigid with the rifle)
      this.root.updateWorldMatrix(true, true);
      this.g2p = new THREE.Matrix4().copy(this.lArm.parent.matrixWorld).invert().multiply(g.matrixWorld);
      this.lScale = this.tmp.setFromMatrixColumn(this.g2p, 0).length();
      this.lRel = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(this.g2p)); this.lRelI = this.lRel.clone().invert();
      this.lArmP = this.lArm.position.clone(); this.lPivot = RIFLE.fore.clone().applyMatrix4(this.g2p);
      // the fist, measured off the hand bones (gun space): where a handle sits in it, which way a blade leaves it, where the forearm runs
      const V = (x, y, z) => new THREE.Vector3(x, y, z), bp = (n, out) => { const o = this.armBody.getObjectByName('mixamorig' + n); return o ? g.worldToLocal(o.getWorldPosition(out)) : null; };
      // (some of the hero models have three bones to a finger, not four: take the ones that are there)
      const cen = (f) => { const o = V(0, 0, 0); let n = 0; for (let i = 1; i <= 4; i++) if (bp('LeftHand' + f + i, this.tmp4)) { o.add(this.tmp4); n++; } return n ? o.multiplyScalar(1 / n) : bp('LeftHand', o) || o; };
      // the hand is posed loosely round the foregrip; a knife wants a fist. Each finger bends further about the axis it already bends about.
      this.fing = [];
      for (const [f, angs] of [['Index', [0.42, 0.5, 0.35]], ['Middle', [0.42, 0.5, 0.35]], ['Ring', [0.45, 0.52, 0.35]], ['Pinky', [0.48, 0.55, 0.35]], ['Thumb', [0.12, 0.3, 0.3]]]) {
        const B = [1, 2, 3].map((i) => this.armBody.getObjectByName('mixamorigLeftHand' + f + i)); if (B.some((o) => !o)) continue;
        const W = B.map((o) => o.getWorldPosition(V(0, 0, 0))), n = V(0, 0, 0).crossVectors(W[1].clone().sub(W[0]), W[2].clone().sub(W[1])).normalize();
        angs.forEach((ang, j) => { const o = B[j], ax = n.clone().applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()).invert()); this.fing.push({ b: o, q0: o.quaternion.clone(), q1: o.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(ax, ang)) }); });
      }
      for (const f of this.fing) f.b.quaternion.copy(f.q1);                                   // measure the closed fist …
      this.root.updateWorldMatrix(true, true);
      this.kC = cen('Middle'); this.kA = cen('Index').sub(cen('Ring')).normalize(); this.kF = this.kC.clone().sub(bp('LeftForeArm', V(0, 0, 0))).normalize();
      const e = this.kF.clone(); e.addScaledVector(this.kA, -e.dot(this.kA)).normalize();                                          // the cutting edge faces the way the fist punches: along the forearm
      const kz = this.kA.clone().negate(), ky = e.negate();
      this.kQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 0).crossVectors(ky, kz), ky, kz));
      this.kPivot = this.kC.clone().applyMatrix4(this.g2p);
      for (const f of this.fing) f.b.quaternion.copy(f.q0); this.fist = 0;                    // … and open it again
      // the slash, keyed in view space by where the hand is, where the forearm points (elbow -> hand) and where the blade points.
      // A backhand cut: cocked beside the rifle, across the screen to the lower left, then out of frame.
      const fr = (f, a) => { const X = f.clone().normalize(), Z = V(0, 0, 0).crossVectors(X, a).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, V(0, 0, 0).crossVectors(Z, X), Z)); };
      const rest = fr(this.kF, this.kA).invert(), key = (p, f, a) => ({ p, q: fr(f, a).multiply(rest) });
      this.kKeys = [key(V(0.2, -0.01, -0.5), V(0.85, 0.42, -0.32), V(-0.3, 0.8, -0.5)), key(V(-0.2, -0.06, -0.42), V(0.12, 0.5, -0.86), V(-0.9, 0.2, -0.4)), key(V(-0.37, -0.2, -0.34), V(0, 0.45, -0.9), V(-0.85, -0.3, -0.4))];
    }
    if (st.melee >= 0) {
      // knife hand: blend rest -> cocked -> cut -> follow-through -> rest, in view space, then express it relative to the rifle
      const p = st.melee, K = this.kKeys, P0 = this.tmp3.copy(this.kC).add(this.lOff).applyQuaternion(g.quaternion).add(g.position), Q0 = g.quaternion;
      const P = this.tmp4, Q = this.q3;
      if (p < 0.2) { const k = seg(p, 0, 0.2); P.copy(P0).lerp(K[0].p, k); Q.copy(Q0).slerp(K[0].q, k); }
      else if (p < 0.44) { const k = Math.pow((p - 0.2) / 0.24, 1.7); P.copy(K[0].p).lerp(K[1].p, k); P.y += Math.sin(k * Math.PI) * 0.035; Q.copy(K[0].q).slerp(K[1].q, k); }
      else if (p < 0.6) { const k = 1 - Math.pow(1 - (p - 0.44) / 0.16, 2); P.copy(K[1].p).lerp(K[2].p, k); Q.copy(K[1].q).slerp(K[2].q, k); }
      else { const k = seg(p, 0.6, 1); P.copy(K[2].p).lerp(P0, k); Q.copy(K[2].q).slerp(Q0, k); }
      const qG = this.q4.copy(Q0).invert().multiply(Q), oG = P.sub(g.position).applyQuaternion(this.q.copy(Q0).invert()).sub(this.kC);
      const qa = this.q2.copy(this.lRel).multiply(qG).multiply(this.lRelI);
      this.lArm.quaternion.copy(qa).multiply(this.lArmQ);
      this.lArm.position.copy(this.lArmP).sub(this.kPivot).applyQuaternion(qa).add(this.kPivot).add(this.tmp.copy(oG).applyQuaternion(this.lRel).multiplyScalar(this.lScale));
      this.knife.quaternion.copy(qG).multiply(this.kQ);
      this.knife.position.copy(this.kC).add(oG).sub(this.tmp.set(0, 0, this.kGrip).applyQuaternion(this.knife.quaternion));
      this.knife.visible = p > 0.04 && p < 0.93;
      this.fist = seg(p, 0, 0.1) - seg(p, 0.86, 1); for (const f of this.fing) f.b.quaternion.copy(f.q0).slerp(f.q1, this.fist);
    } else {
      if (this.fist > 0) { this.fist = 0; for (const f of this.fing) f.b.quaternion.copy(f.q0); }
      // the arm turns about the hand so the forearm keeps coming from below while the rifle rolls, then follows the hand target
      const qa = this.q2.copy(this.lRel).multiply(this.q.setFromAxisAngle(this.az, hRoll)).multiply(this.lRelI);
      this.lArm.quaternion.copy(qa).multiply(this.lArmQ);
      this.lArm.position.copy(this.lArmP).sub(this.lPivot).applyQuaternion(qa).add(this.lPivot).add(this.tmp.set(hx + mv.x, hy + mv.y, hz + mv.z).applyQuaternion(this.lRel).multiplyScalar(this.lScale));
      this.knife.visible = false;
    }
    for (const m of this.leftArm) m.visible = sh < 0.5 && !(st.hideL && st.melee < 0);
    // flash
    this.flashT -= dt; this.flash.visible = this.flashT > 0; this.flashLight.intensity = this.flashT > 0 ? 2.5 * this.flashS : 0;
    if (this.reticle) this.reticle.material.opacity = 0.35 + a * 0.65;
    for (const b of this.brass) { if (b.t > 0.6) { b.m.visible = false; continue; } b.t += dt; b.v.y -= 6 * dt; b.m.position.addScaledVector(b.v, dt); b.m.rotation.x += dt * 20; }
    // shield
    const S = this.shield;
    if (!S) return;
    S.visible = sh > 0.02;
    S.position.set(lerp(-0.45, -0.12, sh) + bx * 0.6, lerp(-0.5, -0.03, sh) + by * 0.6 - this.land, lerp(-0.2, -0.47, sh) + this.hit * 0.03);
    S.rotation.set(lerp(-0.5, 0.02, sh), lerp(0.9, 0.16, sh) + this.swayX * 0.5, lerp(0.5, 0.03, sh));
    this.hit = damp(this.hit, 0, 5, dt);
    this.shieldU.uTime.value = st.time; this.shieldU.uHit.value = this.hit; this.shieldU.uEnergy.value = st.energy;
  }

  // World-space point that lines up on screen with the rifle muzzle (the weapon uses its own FOV).
  muzzleWorld(out, camera) {
    this.gun.updateWorldMatrix(true, false);
    this.gun.localToWorld(this.tmp.copy(this.muzzleP)).project(this.gfx.viewCamera);
    this.tmp2.set(this.tmp.x, this.tmp.y, 0.5).unproject(camera).sub(camera.position).normalize();
    return out.copy(camera.position).addScaledVector(this.tmp2, 1.1);
  }
}
