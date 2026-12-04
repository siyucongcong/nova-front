// Skinned soldiers driven by rifle mocap (Mixamo "Pro Rifle Pack"): the Vanguard hero for players, assault infantry for NPCs.
// One AnimationMixer per soldier picks idle / 8-way walk / run / sprint / crouch / jump / death clips from the replicated state,
// then the upper body is pitched to the aim direction and the hero's shield arm is posed on top.
// The five other heroes (and the Ravager's beast form) are further templates of the same kind: what they wear, carry and how
// tall they stand is data in heroassets.js; they share the rifle mocap, retargeted, plus a few clips of their own.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { clamp, damp, angleDiff } from '/shared/util.js';
import { EnergyShield } from './shield.js';
import { buildRifleLow, loadRifle, RIFLE } from './weapons.js';
import { HERO_LOOK, GUNS, loadHeroModels, loadHeroWeapons, partsOf } from './heroassets.js';

const B = (n) => 'mixamorig' + n;
const DIRS = ['forward', 'forward_right', 'right', 'backward_right', 'backward', 'backward_left', 'left', 'forward_left'];
const DEATHS = ['death_from_the_front', 'death_from_the_back', 'death_from_right', 'death_from_front_headshot', 'death_from_back_headshot'];
const GLOW = [0x39b8ff, 0xff5a36];
// uniform colours per team: [tint rgb, amount, gain, lum lo, lum hi, hue-mask]
const TINT = {
  infantry: { Ch_49_body1: [[[0.30, 0.42, 0.62], 0.92, 2.5, 0, 0, 0], [[0.66, 0.27, 0.2], 0.92, 2.5, 0, 0, 0]], Ch_49_body2: [[[0.3, 0.42, 0.6], 0.85, 1.5, 0, 0, 1], [[0.62, 0.27, 0.2], 0.85, 1.5, 0, 0, 1]] },
  vanguard: { Ch15_body: [[[0.34, 0.52, 0.82], 0.9, 1.5, 0.035, 0.12, 0], [[0.86, 0.36, 0.24], 0.9, 1.5, 0.035, 0.12, 0]], Ch15_body1: [[[0.4, 0.55, 0.8], 0.5, 1.3, 0.05, 0.2, 0], [[0.8, 0.4, 0.3], 0.5, 1.3, 0.05, 0.2, 0]] },
};
for (const k in HERO_LOOK) TINT[k] = HERO_LOOK[k].tint || {};

function tintPatch(s) {
  const t = this.userData.tint;
  s.uniforms.uTint = { value: new THREE.Color(...t[0]) }; s.uniforms.uTintP = { value: new THREE.Vector4(t[1], t[2], t[3], Math.max(t[4], t[3] + 1e-4)) };
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTint; uniform vec4 uTintP;').replace('#include <map_fragment>', `#include <map_fragment>
{ vec3 tc = diffuseColor.rgb; float tl = dot(tc, vec3(0.2126, 0.7152, 0.0722));
  float tm = uTintP.x * (uTintP.w > 0.001 ? smoothstep(uTintP.z, uTintP.w, tl) : 1.0);
  #ifdef TINT_HUE
    tm *= smoothstep(0.84, 0.98, tc.g / max(tc.r, 0.001));
  #endif
  diffuseColor.rgb = mix(tc, uTint * tl * uTintP.y, tm); }`);
}
function teamMaterial(src, cfg, team) {
  const m = src.clone();
  m.metalnessMap = null; m.metalness = 0; m.envMapIntensity = 0.55; m.roughness = 1;
  if (m.emissiveMap) { m.emissive.set(GLOW[team]); m.emissiveIntensity = 2.4; }
  if (cfg) { m.userData = { tint: cfg }; if (cfg[5]) m.defines = { ...(m.defines || {}), TINT_HUE: '' }; m.onBeforeCompile = tintPatch; }
  return m;
}

const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const frameQ = (out, x, n) => { _x.copy(x).normalize(); _y.copy(n).addScaledVector(_x, -n.dot(_x)).normalize(); _z.crossVectors(_x, _y); return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); };

// Bring a freshly loaded character to k times its size, in place. Afterwards nothing in the hierarchy carries a scale: the
// poses below, the retargeting and the first-person arms all count on that.
function rescale(gltf, k) {
  const geos = new Set(), skels = new Set(), tr = (m) => { m.elements[12] *= k; m.elements[13] *= k; m.elements[14] *= k; };
  gltf.scene.traverse((o) => {
    if (o !== gltf.scene) o.position.multiplyScalar(k);
    if (o.isSkinnedMesh) { geos.add(o.geometry); skels.add(o.skeleton); tr(o.bindMatrix); o.bindMatrixInverse.copy(o.bindMatrix).invert(); }
  });
  for (const g of geos) { g.scale(k, k, k); for (const a of g.morphAttributes.position || []) { for (let i = 0; i < a.array.length; i++) a.array[i] *= k; } }
  for (const s of skels) for (const m of s.boneInverses) tr(m);
}
// top of the head in the bind pose (feet on y = 0)
function tallness(gltf) { let top = 0; gltf.scene.traverse((o) => { if (o.isSkinnedMesh) { o.geometry.computeBoundingBox(); top = Math.max(top, o.geometry.boundingBox.max.y); } }); return top || 1.8; }

function template(name, gltf, lodGltf, height = 0) {
  if (height) { const k = height / tallness(gltf); rescale(gltf, k); rescale(lodGltf, k); }
  const scene = gltf.scene; scene.updateMatrixWorld(true);
  const bones = new Map(), bindQ = new Map(), bindP = new Map(), mats = new Map();
  scene.traverse((o) => {
    if (o.isBone) { bones.set(o.name, o); bindQ.set(o.name, o.getWorldQuaternion(new THREE.Quaternion())); bindP.set(o.name, o.getWorldPosition(new THREE.Vector3())); }
    if (o.isSkinnedMesh) { o.userData.lod = 0; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; mats.set(o.material.name, o.material); }
  });
  lodGltf.scene.updateMatrixWorld(true);
  const lods = []; lodGltf.scene.traverse((o) => { if (o.isSkinnedMesh) lods.push(o); });
  for (const m of lods) {
    const skel = new THREE.Skeleton(m.skeleton.bones.map((b) => bones.get(b.name)), m.skeleton.boneInverses), parent = scene.getObjectByName(m.parent.name) || scene;
    m.material = mats.get(m.material.name) || m.material; m.userData.lod = 1; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.visible = false;
    parent.add(m); m.bind(skel, m.bindMatrix);
  }
  const teamMats = [0, 1].map((team) => { const map = new Map(); for (const [n, m] of mats) map.set(m, teamMaterial(m, TINT[name][n] && TINT[name][n][team], team)); return map; });
  // bind frames of the arms for the poses put on top of the mocap (elbows flex toward +Z in the T-pose). The shield arm is the left one.
  const dir = (a, b) => new THREE.Vector3().subVectors(bindP.get(B(b)), bindP.get(B(a))).normalize(), Z = new THREE.Vector3(0, 0, 1);
  const arms = {};
  for (const S of ['Left', 'Right']) {
    const armDir = dir(S + 'Arm', S + 'ForeArm'), foreDir = dir(S + 'ForeArm', S + 'Hand');
    arms[S] = { armInv: frameQ(new THREE.Quaternion(), armDir, new THREE.Vector3().crossVectors(armDir, Z)).invert(), foreInv: frameQ(new THREE.Quaternion(), foreDir, new THREE.Vector3().crossVectors(foreDir, Z)).invert(),
      armLen: bindP.get(B(S + 'Arm')).distanceTo(bindP.get(B(S + 'ForeArm'))), foreLen: bindP.get(B(S + 'ForeArm')).distanceTo(bindP.get(B(S + 'Hand'))), handBind: bones.get(B(S + 'Hand')).quaternion.clone() };
  }
  let top = 0; for (const p of bindP.values()) top = Math.max(top, p.y);
  return { name, scene, bones, bindQ, bindP, teamMats, hipY: bindP.get(B('Hips')).y, arms, ...arms.Left, tall: height || top + 0.1, muzzle: RIFLE.muzzle, aimYaw: 0, look: HERO_LOOK[name] || {} };
}

// Clips were exported on the infantry skeleton (A). Strip root motion, keep only rotations + hip height, retarget onto B.
function prepClips(src, A, T) {
  const out = new Map(), same = A === T, ky = T.hipY / A.hipY, I = new THREE.Quaternion(), L = new THREE.Quaternion(), R = new THREE.Quaternion(), q = new THREE.Quaternion();
  for (const clip of src) {
    const tracks = []; let speed = 0;
    for (const tr of clip.tracks) {
      const dot = tr.name.lastIndexOf('.'), node = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1), bone = T.bones.get(node);
      if (!bone) continue;
      if (prop === 'position') {
        if (node !== B('Hips')) continue;
        const v = Float32Array.from(tr.values), n = v.length / 3, loop = !/^(death|jump_up|jump_down)/.test(clip.name);
        const x0 = v[0], z0 = v[2], dx = v[n * 3 - 3] - x0, dz = v[n * 3 - 1] - z0;
        speed = Math.hypot(dx, dz) / Math.max(0.05, clip.duration);
        for (let i = 0; i < n; i++) { const k = loop ? i / (n - 1) : 0; v[i * 3] = (v[i * 3] - x0 - dx * k) * ky; v[i * 3 + 1] *= ky; v[i * 3 + 2] = (v[i * 3 + 2] - z0 - dz * k) * ky; }
        tracks.push(new THREE.VectorKeyframeTrack(tr.name, tr.times, v));
      } else if (prop === 'quaternion') {
        if (same) { tracks.push(tr); continue; }
        const pn = bone.parent && bone.parent.isBone ? bone.parent.name : null;
        L.copy(pn ? T.bindQ.get(pn) : I).invert().multiply(pn ? A.bindQ.get(pn) || I : I);
        R.copy(A.bindQ.get(node) || I).invert().multiply(T.bindQ.get(node));
        const v = Float32Array.from(tr.values);
        for (let i = 0; i < v.length; i += 4) { q.fromArray(v, i).premultiply(L).multiply(R).toArray(v, i); }
        tracks.push(new THREE.QuaternionKeyframeTrack(tr.name, tr.times, v));
      }
    }
    const c = new THREE.AnimationClip(clip.name, clip.duration, tracks); c.speed = speed;
    out.set(clip.name, c);
  }
  return out;
}

// A template that moves differently borrows the names the Actor asks for: the beast answers every gait with its own three
// clips, the Phantom walks with pistol mocap (crouching, jumping and dying stay as they are).
const GAITS = ['walk', 'run', 'sprint', 'walk_crouching'];
function aliasClips(T, set) {
  const c = T.clips, put = (name, src) => { if (c.has(src)) c.set(name, c.get(src)); };
  T.rifleIdle = c.get('idle_aiming');                         // (the first-person arms and the gun fit are taken from the rifle grip whatever the hero)
  if (set === 'beast') {
    for (const n of ['idle', 'idle_aiming', 'idle_crouching', 'idle_crouching_aiming']) put(n, 'beast_idle');
    for (const g of GAITS) for (const d of DIRS) put(g + '_' + d, g === 'walk' || g === 'walk_crouching' ? 'beast_walk' : 'beast_run');
    put('jump_loop', 'beast_jump');
    for (const n of [...DEATHS, 'death_crouching_headshot_front']) put(n, 'beast_death');
    T.turnBody = true;                                        // no strafing clips: the body turns into the movement instead
  } else if (set === 'pistol') {
    put('idle', 'pistol_idle'); put('idle_aiming', 'pistol_idle'); put('idle_crouching', 'pistol_crouch_idle'); put('idle_crouching_aiming', 'pistol_crouch_idle');
    for (const g of ['walk', 'run', 'sprint']) for (const d of DIRS) {
      const k = g === 'walk' ? 'walk' : 'run';
      put(g + '_' + d, d === 'left' ? 'pistol_strafe_left' : d === 'right' ? 'pistol_strafe_right' : d.startsWith('forward') ? `pistol_${k}_forward` : `pistol_${k}_backward`);
    }
  }
}

// Where the rifle sits in the right hand: measured from the aiming pose so both palms land on grip and handguard.
// (Every other gun is stored with its pistol grip on the rifle's, so the same fit serves them all.)
function measureRifle(T) {
  const root = SkeletonUtils.clone(T.scene), mixer = new THREE.AnimationMixer(root), bone = (n) => root.getObjectByName(B(n));
  mixer.clipAction(T.rifleIdle || T.clips.get('idle_aiming')).play(); mixer.setTime(0.01); root.updateMatrixWorld(true);
  const wp = (n) => bone(n).getWorldPosition(new THREE.Vector3()), down = new THREE.Vector3(0, -1, 0);
  const palm = (side) => {
    const h = bone(side + 'Hand'), q = h.getWorldQuaternion(new THREE.Quaternion()).multiply(T.bindQ.get(B(side + 'Hand')).clone().invert());
    return wp(side + 'Hand').lerp(wp(side + 'HandMiddle1'), 0.82).addScaledVector(down.clone().applyQuaternion(q), 0.034);
  };
  const pr = palm('Right'), pl = palm('Left'), up = new THREE.Vector3(0, 1, 0);
  const d = pl.clone().sub(pr).normalize(), r = new THREE.Vector3().crossVectors(d, up).normalize();
  const g = RIFLE.fore.clone().sub(RIFLE.grip), a = Math.atan2(g.y, -g.z);
  const F = d.clone().multiplyScalar(Math.cos(a)).addScaledVector(new THREE.Vector3().crossVectors(r, d), -Math.sin(a)).normalize();
  const rx = new THREE.Vector3().crossVectors(F, up).normalize(), ry = new THREE.Vector3().crossVectors(rx, F);
  const Q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(rx, ry, F.clone().negate()));
  const P = pr.clone().sub(RIFLE.grip.clone().applyQuaternion(Q));
  T.rifleModel = new THREE.Matrix4().compose(P, Q, new THREE.Vector3(1, 1, 1));   // rifle in character space for the aiming pose (first-person arms hang off it)
  T.rifleLocal = bone('RightHand').matrixWorld.clone().invert().multiply(T.rifleModel);
  T.aimYaw = Math.atan2(F.x, F.z);
  mixer.stopAllAction(); mixer.uncacheRoot(root);
}
// A pistol in each hand, placed in the bind pose (T-pose: palms down, thumbs forward): barrel along wrist -> knuckles, top of the
// slide toward the thumb, grip in the palm. Then where that points in the pistol stance, so the body can be squared up to the aim.
function measureHands(T) {
  const P = (n) => T.bindP.get(B(n)), one = new THREE.Vector3(1, 1, 1);
  T.handGun = {};
  for (const S of ['Right', 'Left']) {
    const fwd = new THREE.Vector3().subVectors(P(S + 'HandMiddle1'), P(S + 'Hand')).normalize(), up = new THREE.Vector3(0, 0, 1);
    up.addScaledVector(fwd, -up.dot(fwd)).normalize();
    const z = fwd.clone().negate(), Q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, z), up, z));
    const palm = P(S + 'Hand').clone().lerp(P(S + 'HandMiddle1'), 0.82); palm.y -= 0.034;
    const M = new THREE.Matrix4().compose(palm.sub(RIFLE.grip.clone().applyQuaternion(Q)), Q, one);
    T.handGun[S] = new THREE.Matrix4().compose(P(S + 'Hand'), T.bindQ.get(B(S + 'Hand')), one).invert().multiply(M);
  }
  T.rifleLocal = T.handGun.Right;
  const root = SkeletonUtils.clone(T.scene), mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(T.clips.get('idle_aiming')).play(); mixer.setTime(0.01); root.updateMatrixWorld(true);
  const F = new THREE.Vector3(0, 0, -1).transformDirection(root.getObjectByName(B('RightHand')).matrixWorld.clone().multiply(T.handGun.Right));
  T.aimYaw = Math.atan2(F.x, F.z);
  mixer.stopAllAction(); mixer.uncacheRoot(root);
}

export async function loadCharacters() {
  const L = new GLTFLoader(), get = (f) => L.loadAsync('/assets/' + f);
  const [inf, infLod, van, vanLod, anim, rifle] = await Promise.all([get('infantry.glb'), get('infantry_lod.glb'), get('vanguard.glb'), get('vanguard_lod.glb'), get('rifle_anims.glb'), loadRifle()]);
  const infantry = template('infantry', inf, infLod), vanguard = template('vanguard', van, vanLod);
  infantry.clips = prepClips(anim.animations, infantry, infantry); vanguard.clips = prepClips(anim.animations, infantry, vanguard);
  measureRifle(infantry); measureRifle(vanguard);
  const out = { infantry, vanguard, rifle, heroWeapons: {} };
  // the other heroes: a missing or broken file leaves that hero looking like the Vanguard instead of stopping the game
  try {
    const [H, W] = await Promise.all([loadHeroModels(), loadHeroWeapons()]);
    out.heroWeapons = W;
    const clips = [...anim.animations, ...H.anims];
    for (const name in HERO_LOOK) {
      const look = HERO_LOOK[name], [g, gl] = H.models[name], T = template(name, g, gl, look.height);
      T.clips = prepClips(clips, infantry, T); aliasClips(T, look.clips);
      if (look.gun && W[look.gun]) { measureRifle(T); T.rifleFit = T.rifleModel; T.gunParts = partsOf(W[look.gun].tp); T.muzzle = GUNS[look.gun].muzzle; if (look.dual) measureHands(T); }
      else { T.rifleLocal = new THREE.Matrix4(); T.rifleModel = new THREE.Matrix4(); T.gunParts = []; }
      if (look.melee && W[look.melee]) T.meleeParts = partsOf(W[look.melee].tp);
      out[name] = T;
    }
  } catch (e) { console.warn('hero models missing, everybody looks like the Vanguard', e); }
  return out;
}

// one-shot clips that only take the upper body (the legs keep walking underneath)
const UPPER = new Set(['beast_swipe', 'beast_punch', 'beast_roar', 'warcry', 'swing_down', 'swing_side', 'stab']);
const upperOf = (clip) => (clip.upper ||= new THREE.AnimationClip(clip.name + '_upper', clip.duration, clip.tracks.filter((t) => /Spine|Neck|Head|Shoulder|Arm|Hand/.test(t.name))));

const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion(), _qR = new THREE.Quaternion();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _v5 = new THREE.Vector3(), XA = new THREE.Vector3(1, 0, 0);
// orientation + position of a bone in character space (the hierarchy carries no scale)
function modelPose(bone, root, q, p) { q.copy(bone.quaternion); p.copy(bone.position); for (let o = bone.parent; o && o !== root; o = o.parent) { p.applyQuaternion(o.quaternion).add(o.position); q.premultiply(o.quaternion); } }

class Actor {
  constructor(R, tpl, slot) {
    this.R = R; this.tpl = tpl; this.slot = slot; this.team = -1; this.lod = -1; this.shadow = null;
    const root = (this.root = SkeletonUtils.clone(tpl.scene)); root.rotation.order = 'YXZ';
    this.meshes = [[], []]; this.b = {};
    root.traverse((o) => { if (o.isSkinnedMesh) { o.userData.src = o.material; this.meshes[o.userData.lod].push(o); } else if (o.isBone) this.b[o.name.slice(9)] = o; });
    this.spine = [this.b.Spine, this.b.Spine1, this.b.Spine2];
    this.mixer = new THREE.AnimationMixer(root); this.actions = new Map(); this.cur = null; this.curName = ''; this.dir = 0; this.acc = 0; this.skipped = true; this.wasAlive = true; this.deathName = ''; this.shT = 0; this.aimT = 0;
    this.ghost = 0; this.emoteId = -1; this.emoteT = 0; this.over = new Map(); this.overAct = null; this.overT = 0; this.turn = 0; this.turnTo = 0; this.spinA = 0;
    // what the template carries: the rifle unless it says otherwise (a part with a pivot turns about it: the minigun's barrels)
    this.gunMeshes = []; this.spinners = [];
    const gun = (hand, local) => {
      const g = new THREE.Group();
      for (const p of tpl.gunParts || R.rifleParts) {
        const m = new THREE.Mesh(p.geometry, p.material); m.castShadow = true; this.gunMeshes.push(m);
        if (p.pivot) { const h = new THREE.Group(); h.position.copy(p.pivot); h.add(m); g.add(h); this.spinners.push(h); } else g.add(m);
      }
      g.matrixAutoUpdate = false; g.matrix.copy(local); hand.add(g); return g;
    };
    this.rifle = gun(this.b.RightHand, tpl.rifleLocal);
    if (tpl.handGun) this.gunL = gun(this.b.LeftHand, tpl.handGun.Left);
    if (tpl.name === 'vanguard') {
      const frame = new THREE.Mesh(R.shieldFrameGeo, R.shieldFrameMat); frame.castShadow = true;
      // the projector on the forearm (hub and three arms) and the light it throws: gfx/shield.js. The light is beside the
      // projector, not on it: when it breaks, the shards stay where it stood while the arm comes down.
      this.shield = new THREE.Group(); this.shield.add(frame); root.add(this.shield);
      this.sfx = new EnergyShield(0, { apothem: 0.56, bulge: 0.1, front: 1, hubY: 0.2 }); root.add(this.sfx.group); this.sfx.group.visible = false;      // (the dome hangs a little below the projector: head to knees)
      this.shE = 1; this.shOff = 9; this.shWas = false;
      this.back = new THREE.Mesh(R.packGeo, R.shieldFrameMat); this.back.position.set(0, 0.04, -0.17); this.back.castShadow = true; this.b.Spine2.add(this.back);
    }
  }
  dispose() {
    this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.mixer.getRoot());
    const done = new Set();
    for (const l of this.meshes) for (const m of l) if (m.skeleton && !done.has(m.skeleton)) { done.add(m.skeleton); m.skeleton.dispose(); }
    if (this.sfx) this.sfx.dispose();
  }
  setTeam(team) {
    this.team = team; this.ghost = 0; const map = this.tpl.teamMats[team];
    for (const l of this.meshes) for (const m of l) m.material = map.get(m.userData.src) || m.userData.src;
    if (this.sfx) this.sfx.setTeam(team);
  }
  setLod(lod, shadow) {
    if (lod !== this.lod) { this.lod = lod; for (let l = 0; l < 2; l++) for (const m of this.meshes[l]) m.visible = l === lod; }
    if (shadow !== this.shadow) { this.shadow = shadow; for (const l of this.meshes) for (const m of l) m.castShadow = shadow; for (const m of this.gunMeshes) m.castShadow = shadow; }
  }
  // optic camouflage: 1 = somebody of our own side (a pale figure), 2 = an enemy (the rim of a silhouette, no shadow, no weapon)
  setGhost(g) {
    this.ghost = g; const gm = g ? this.R.ghostMats[g - 1] : null, map = this.tpl.teamMats[this.team];
    for (const l of this.meshes) for (const m of l) m.material = gm || map.get(m.userData.src) || m.userData.src;
  }
  play(name, fade, once, restart) {
    if (this.curName === name && !restart) return;
    const clip = this.tpl.clips.get(name); if (!clip) return;
    if (!restart && this.cur && this.cur.getClip() === clip) { this.curName = name; return; }      // another name for what is playing already
    let act = this.actions.get(clip); if (!act) { act = this.mixer.clipAction(clip); this.actions.set(clip, act); }
    const prev = this.cur === act ? null : this.cur;
    act.reset(); act.setEffectiveTimeScale(1); act.setEffectiveWeight(1);
    if (once) { act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; } else { act.setLoop(THREE.LoopRepeat, Infinity); act.clampWhenFinished = false; }
    if (prev && fade > 0) { if (!once && clip.speed > 0.5 && prev.getClip().speed > 0.5) act.time = (prev.time / prev.getClip().duration) * clip.duration; act.crossFadeFrom(prev, fade, false); }
    else if (prev) prev.stop();
    act.play(); this.cur = act; this.curName = name;
  }
  // the upper body plays a clip once, far outweighing whatever the legs are doing
  _overlay(clip) {
    let act = this.over.get(clip);
    if (!act) { act = this.mixer.clipAction(upperOf(clip)); act.setLoop(THREE.LoopOnce, 1); this.over.set(clip, act); }
    if (this.overAct && this.overAct !== act) this.overAct.stop();
    act.reset(); act.setEffectiveWeight(30); act.fadeIn(0.07); act.play();
    this.overAct = act; this.overT = clip.duration; this.overOut = false;
  }
  // s: { speed, moveF, moveR, crouch, sprint, shield, aim, air, pitch, dead, seed } + emote / emoteId (a clip to play once),
  //    pose (a clip to stand in), spin (0..1: the barrels), melee
  update(s, dt) {
    const alive = s.dead < 0;
    if (alive && !this.wasAlive) { this.mixer.stopAllAction(); this.cur = null; this.curName = ''; this.overT = 0; this.emoteT = 0; }
    if (this.emoteId === -1) this.emoteId = s.emoteId | 0;                      // (a new body does not replay what the old one did)
    else if ((s.emoteId | 0) !== this.emoteId) {
      this.emoteId = s.emoteId | 0;
      const c = alive && s.emote ? this.tpl.clips.get(s.emote) : null;
      if (c && UPPER.has(s.emote)) this._overlay(c); else if (c) { this.play(s.emote, 0.1, true, true); this.emoteT = c.duration - 0.22; }
    }
    if (this.emoteT > 0) this.emoteT = alive ? this.emoteT - dt : 0;
    if (this.overT > 0) { this.overT -= dt; if (!alive) { this.overAct.stop(); this.overT = 0; } else if (this.overT < 0.2 && !this.overOut) { this.overOut = true; this.overAct.fadeOut(0.2); } }
    let scale = 1; this.turnTo = 0;
    if (!alive) {
      if (this.wasAlive || !this.deathName) this.deathName = s.crouch ? 'death_crouching_headshot_front' : DEATHS[s.seed % DEATHS.length];
      const fresh = this.curName !== this.deathName;
      this.play(this.deathName, this.cur ? 0.12 : 0, true);
      if (fresh && s.dead > 0.3) this.cur.time = Math.min(this.cur.getClip().duration, s.dead);
    } else if (this.emoteT > 0) { /* a leap, a roar: let it play out */ }
    else if (s.vault) this.play('idle_crouching', 0.1);             // tucked up; the lean and the planted hand are added below
    else if (s.air) this.play('jump_loop', 0.14);
    else if (s.speed < 0.45) this.play(s.pose && this.tpl.clips.has(s.pose) ? s.pose : s.crouch ? (s.aim ? 'idle_crouching_aiming' : 'idle_crouching') : s.aim || s.shield ? 'idle_aiming' : 'idle', 0.25);
    else {
      const ang = Math.atan2(s.moveR, s.moveF);
      if (Math.abs(angleDiff(ang, this.dir * 0.7854)) > 0.6) this.dir = ((Math.round(ang / 0.7854) % 8) + 8) % 8;
      const gait = s.crouch ? 'walk_crouching' : s.sprint && s.speed > 4.4 ? 'sprint' : s.speed > 2.9 ? 'run' : 'walk';
      const back = this.tpl.turnBody && Math.abs(ang) > 2.1;
      if (this.tpl.turnBody) this.turnTo = back ? ang - Math.sign(ang) * Math.PI : clamp(ang, -1.45, 1.45);
      this.play(gait + '_' + DIRS[this.tpl.turnBody ? 0 : this.dir], 0.2);
      const cs = this.cur.getClip().speed; if (cs > 0.3) scale = clamp(s.speed / cs, 0.6, 1.7) * (back ? -1 : 1);
    }
    this.turn = damp(this.turn, this.turnTo, 7, dt);
    this.wasAlive = alive;
    if (this.cur) this.cur.timeScale = scale;
    this.mixer.update(dt);
    if (this.spinners.length && s.spin > 0) { this.spinA += dt * 34 * s.spin; for (const h of this.spinners) h.rotation.z = this.spinA; }
    this.rifle.visible = this.ghost !== 2; if (this.gunL) this.gunL.visible = this.ghost !== 2 && !(alive && s.melee >= 0);
    if (!alive) { if (this.shield) { this.shield.visible = false; this.sfx.group.visible = false; this.sfx.reset(); this.shE = 1; this.shWas = false; } if (this.knife) this.knife.visible = false; return; }
    // climbing over a wall / through a window: body pitched forward over the obstacle, support hand planted on it
    const vk = (this.vaultT = damp(this.vaultT || 0, s.vault ? 1 : 0, s.vault ? 16 : 9, dt));
    if (vk > 0.01) this.b.Hips.quaternion.premultiply(_qR.setFromAxisAngle(XA, 0.62 * vk));
    // lean the upper body into the aim pitch
    this.aimT = damp(this.aimT, s.sprint && !s.aim ? 0.35 : 1, 8, dt);
    const pitch = s.pitch * this.aimT * (this.tpl.turnBody ? 0.45 : 1), W = _q1.copy(this.b.Hips.quaternion);
    _qR.setFromAxisAngle(XA, -pitch / 3);
    for (const bone of this.spine) { _q2.copy(W).invert().multiply(_qR).multiply(W).multiply(bone.quaternion); bone.quaternion.copy(_q2); W.multiply(bone.quaternion); }
    if (vk > 0.01) poseShieldArm(this.tpl, this.b, this.root, -1.15, vk, _v5);
    // knife cut with the support hand
    if (s.melee >= 0) { poseKnifeArm(this.tpl, this.b, this.root, s.melee, pitch); if (!this.knife) this._makeKnife(); }
    if (this.knife) this.knife.visible = s.melee > 0.05 && s.melee < 0.92;
    if (this.shield) this._shield(s, dt, pitch);
  }
  // a blade in the left fist, pointing out of its thumb side (worked out from where the finger bones sit on the hand)
  _makeKnife() {
    const h = this.b.LeftHand, i1 = this.b.LeftHandIndex1, p1 = this.b.LeftHandPinky1 || this.b.LeftHandRing1, m1 = this.b.LeftHandMiddle1;
    if (!h || !i1 || !p1 || !m1) return;
    const dir = _v1.copy(i1.position).sub(p1.position).normalize();
    let k;
    if (this.tpl.meleeParts) { k = this.knife = new THREE.Group(); for (const p of this.tpl.meleeParts) k.add(new THREE.Mesh(p.geometry, p.material)); }      // the hero's own: a wrench, a phase blade
    else { k = this.knife = new THREE.Mesh(this.R.knifeGeo, this.R.knifeMat); k.castShadow = false; }
    k.quaternion.setFromUnitVectors(_v2.set(0, 0, -1), dir); k.position.copy(m1.position).multiplyScalar(0.8); k.scale.setScalar(1 / (h.getWorldScale(_v3).x || 1));
    h.add(k);
  }
  _shield(s, dt, pitch) {
    const k = (this.shT = damp(this.shT, s.shield ? 1 : 0, 12, dt)), fx = this.sfx, G = fx.group;
    // what is left in it: the server says so with every hit (Characters.shieldHit), in between it is reckoned from the Vanguard's base numbers
    if (s.shieldE != null) this.shE = s.shieldE;
    else if (s.shield) { this.shE = Math.max(0, this.shE - 0.08 * dt); this.shOff = 0; } else if ((this.shOff += dt) > 1.2) this.shE = Math.min(1, this.shE + 0.14 * dt);
    if (this.shWas && !s.shield && this.shE < 0.04) fx.break();      // (a server that does not send 'sb' yet)
    this.shWas = s.shield;
    fx.update(dt, this.R.uTime.value, s.shield, this.shE);
    this.shield.visible = k > 0.05; this.back.visible = k < 0.5; G.visible = fx.busy;
    if (k < 0.02) return;
    poseShieldArm(this.tpl, this.b, this.root, pitch, k, this.shield.position).z += 0.1;
    this.shield.quaternion.setFromAxisAngle(XA, -pitch * 0.75); this.shield.scale.setScalar(0.4 + 0.6 * k);
    if (fx.brk < 0) { G.position.copy(this.shield.position); G.position.y -= 0.112; G.position.z += 0.03; G.quaternion.copy(this.shield.quaternion); }
  }
}

// Raises the left forearm across the chest (blend k) and returns the character-space point the shield hub sits on.
export function poseShieldArm(T, b, root, pitch, k, out) {
  modelPose(b.LeftShoulder, root, _q1, _v1);                                    // shoulder girdle in character space
  _v2.copy(b.LeftArm.position).applyQuaternion(_q1).add(_v1);                   // shoulder joint
  _qR.setFromAxisAngle(XA, -pitch * 0.75);
  const a = _v3.set(0.34, -0.5, 0.8).normalize().applyQuaternion(_qR), f = _v4.set(-0.86, 0.22, 0.46).normalize().applyQuaternion(_qR);
  const n = _v1.crossVectors(a, f).normalize();
  frameQ(_q2, a, n).multiply(T.armInv).multiply(T.bindQ.get(B('LeftArm')));     // new upper-arm orientation
  _q3.copy(_q1).invert().multiply(_q2); b.LeftArm.quaternion.slerp(_q3, k);
  frameQ(_q4, f, n).multiply(T.foreInv).multiply(T.bindQ.get(B('LeftForeArm')));
  _q3.copy(_q2).invert().multiply(_q4); b.LeftForeArm.quaternion.slerp(_q3, k);
  b.LeftHand.quaternion.slerp(T.handBind, k);
  return out.copy(_v2).addScaledVector(a, T.armLen).addScaledVector(f, T.foreLen * 0.55);
}

// Either arm (S: 'Left' | 'Right') put where it is wanted: upper arm along a, forearm along f (character space, unit vectors).
const _n = new THREE.Vector3();
export function poseArm(T, b, root, S, a, f, k = 1) {
  const A = T.arms[S];
  modelPose(b[S + 'Shoulder'], root, _q1, _v1);
  _n.crossVectors(a, f).normalize();
  frameQ(_q2, a, _n).multiply(A.armInv).multiply(T.bindQ.get(B(S + 'Arm')));
  _q3.copy(_q1).invert().multiply(_q2); b[S + 'Arm'].quaternion.slerp(_q3, k);
  frameQ(_q4, f, _n).multiply(A.foreInv).multiply(T.bindQ.get(B(S + 'ForeArm')));
  _q3.copy(_q2).invert().multiply(_q4); b[S + 'ForeArm'].quaternion.slerp(_q3, k);
}
/** the shoulder joint of that arm in character space */
export function shoulderOf(b, root, S, out) { modelPose(b[S + 'Shoulder'], root, _q1, _v1); return out.copy(b[S + 'Arm'].position).applyQuaternion(_q1).add(_v1); }

// The support arm through a knife cut (p = 0..1): cocked up beside the head, then down and across the body, then back to the rifle.
export function poseKnifeArm(T, b, root, p, pitch) {
  const ss = THREE.MathUtils.smoothstep, k = ss(p, 0, 0.2) * (1 - ss(p, 0.62, 1)), c = ss(p, 0.2, 0.46);
  modelPose(b.LeftShoulder, root, _q1, _v1);
  _qR.setFromAxisAngle(XA, -pitch * 0.75);
  const a = _v3.set(0.55, 0.1, 0.6).lerp(_v2.set(0.08, -0.32, 0.94), c).normalize().applyQuaternion(_qR), f = _v4.set(-0.2, 0.85, 0.3).lerp(_v2.set(-0.66, -0.26, 0.7), c).normalize().applyQuaternion(_qR);
  const n = _v1.crossVectors(a, f).normalize();
  frameQ(_q2, a, n).multiply(T.armInv).multiply(T.bindQ.get(B('LeftArm')));
  _q3.copy(_q1).invert().multiply(_q2); b.LeftArm.quaternion.slerp(_q3, k);
  frameQ(_q4, f, n).multiply(T.foreInv).multiply(T.bindQ.get(B('LeftForeArm')));
  _q3.copy(_q2).invert().multiply(_q4); b.LeftForeArm.quaternion.slerp(_q3, k);
}

export class CharacterRenderer {
  constructor(scene, assets, opts = {}) {
    this.scene = scene; this.assets = assets; this.actors = new Map(); this.frame = 0; this.uTime = { value: 0 }; this.shadowRange = opts.shadowRange || 60; this.slots = 0;
    this.knifeGeo = new THREE.BoxGeometry(0.004, 0.03, 0.27).translate(0, 0, -0.075); this.knifeMat = new THREE.MeshStandardMaterial({ color: 0x9aa2a8, roughness: 0.3, metalness: 0.9 });
    this.rifleParts = assets.rifle ? assets.rifle.tp : [{ geometry: buildRifleLow(), material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.5, envMapIntensity: 0.5 }) }];
    // optic camouflage: only the rim of the figure shows — clearly for the own side, barely for the other
    const ghost = (col, op, base) => {
      const m = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.7, roughness: 0.3, metalness: 0, transparent: true, opacity: op, depthWrite: false });
      m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', `diffuseColor.a *= ${base.toFixed(2)} + ${(1 - base).toFixed(2)} * pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.5);\n#include <alphatest_fragment>`); };
      return m;
    };
    this.ghostMats = [ghost(0x8fdcff, 0.75, 0.22), ghost(0xc4dcec, 0.3, 0.03)];
    const fr = [new THREE.CylinderGeometry(0.06, 0.075, 0.04, 6).rotateX(Math.PI / 2), new THREE.CylinderGeometry(0.085, 0.085, 0.012, 6).rotateX(Math.PI / 2).translate(0, 0, -0.012)];
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;      // three arms: up, down-left, down-right
      fr.push(new THREE.BoxGeometry(0.024, 0.09, 0.018).translate(0, 0.1, 0.004).rotateZ(a), new THREE.BoxGeometry(0.044, 0.026, 0.028).translate(0, 0.155, 0.008).rotateZ(a));
    }
    this.packGeo = mergeSimple([new THREE.CylinderGeometry(0.1, 0.12, 0.05, 6).rotateX(Math.PI / 2), new THREE.CylinderGeometry(0.05, 0.05, 0.07, 6).rotateX(Math.PI / 2), new THREE.BoxGeometry(0.24, 0.03, 0.03), new THREE.BoxGeometry(0.03, 0.24, 0.03)]);
    this.shieldFrameGeo = mergeSimple(fr);
    this.shieldFrameMat = new THREE.MeshStandardMaterial({ color: 0x23272c, roughness: 0.45, metalness: 0.8 });
    this.frustum = new THREE.Frustum(); this.sphere = new THREE.Sphere(new THREE.Vector3(), 2.6); this.cam = new THREE.Vector3(); this.pm = new THREE.Matrix4();
  }
  begin(camera, time) {
    this.frame++; this.uTime.value = time; this.cam.copy(camera.position);
    this.frustum.setFromProjectionMatrix(this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }
  // s: { x,y,z,yaw,pitch, speed, moveF, moveR, crouch, sprint, shield, aim, air, hero, team, dead (<0 alive), seed }
  //    + tpl (name of a hero template; default: Vanguard for players, infantry for NPCs), ghost (0 / 1 / 2, see Actor.setGhost),
  //    left (the next round leaves the left-hand gun) and what Actor.update reads
  draw(id, s, dt, muzzleOut) {
    const tpl = (s.tpl && this.assets[s.tpl]) || (s.hero ? this.assets.vanguard : this.assets.infantry);
    let a = this.actors.get(id);
    if (!a || a.tpl !== tpl) { if (a) { this.scene.remove(a.root); a.dispose(); } a = new Actor(this, tpl, this.slots++); this.actors.set(id, a); this.scene.add(a.root); }
    if (a.team !== s.team) a.setTeam(s.team);
    if ((s.ghost | 0) !== a.ghost) a.setGhost(s.ghost | 0);
    a.seen = this.frame; a.acc += dt;
    const dist = Math.hypot(s.x - this.cam.x, s.z - this.cam.z, s.y - this.cam.y);
    this.sphere.center.set(s.x, s.y + 1, s.z);
    const vis = dist < 420 && this.frustum.intersectsSphere(this.sphere);
    a.root.visible = vis;
    if (muzzleOut) muzzleOut.set(s.x - Math.sin(s.yaw) * 0.75, s.y + (s.crouch ? 1.0 : 1.42), s.z - Math.cos(s.yaw) * 0.75);
    if (!vis) { a.skipped = true; return; }
    a.setLod(dist > (s.hero ? 40 : 26) ? 1 : 0, dist < this.shadowRange && !a.ghost);
    const sink = s.dead > 9 ? clamp((s.dead - 9) / 2.5, 0, 1) * 0.6 : 0;
    a.root.position.set(s.x, s.y - sink, s.z); a.root.rotation.y = s.yaw + Math.PI - (s.dead < 0 ? tpl.aimYaw * 0.8 + a.turn : 0);
    const every = dist < 55 ? 1 : dist < 120 ? 2 : 4;
    if (a.skipped || (this.frame + a.slot) % every === 0) { a.update(s, Math.min(a.acc, 0.25)); a.acc = 0; a.skipped = false; }
    if (muzzleOut && dist < 150 && s.dead < 0 && a.gunMeshes.length) { const g = s.left && a.gunL ? a.gunL : a.rifle; g.updateWorldMatrix(true, false); muzzleOut.copy(tpl.muzzle).applyMatrix4(g.matrixWorld); }
  }
  end() {
    for (const a of this.actors.values()) if (a.seen !== this.frame && a.root.visible) { a.root.visible = false; a.skipped = true; }
    // players come and go for hours: free soldiers that have not been drawn for a while (bone textures, mixers)
    if (this.frame % 600 === 0) for (const [id, a] of this.actors) if (this.frame - a.seen > 1800) { this.scene.remove(a.root); a.dispose(); this.actors.delete(id); }
  }
  clear() { for (const a of this.actors.values()) { a.root.visible = false; a.skipped = true; } }
  // The shield of soldier `id` stopped a round that came from `from` (a world position, or nothing). left: the energy
  // still in it, 0..1, when the server says so. hx, hy: a point on the shield instead (in apothems; the test tools).
  shieldHit(id, from, left, hx, hy) {
    const a = this.actors.get(id); if (!a || !a.sfx) return;
    a.shE = left != null ? left : Math.max(0, a.shE - 0.03);
    if (hx != null) return a.sfx.hit(hx, hy);
    if (from) { a.sfx.group.updateWorldMatrix(true, false); a.sfx.group.worldToLocal(_v1.set(from.x, from.y + 1.2, from.z)); }
    a.sfx.hitFrom(from ? _v1 : null);
  }
  shieldBreak(id) { const a = this.actors.get(id); if (a && a.sfx) { a.shE = 0; a.shWas = false; a.sfx.break(); } }
}

function mergeSimple(list) {   // tiny local merge for the shield frame (positions + normals only)
  const pos = [], nor = [];
  for (const g of list) { const n = g.index ? g.toNonIndexed() : g; pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array); }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
