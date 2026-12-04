// Merges the extra Mixamo clips the heroes use (pistol locomotion, the mutant "Creature Pack", a few one-off moves) into one
// small GLB: one skeleton (the infantry's — every clip was exported on Ch49 without skin), one named animation per clip,
// 16-bit rotations. Long clips are trimmed to the part the game plays.
// usage: node build-hero-anims.mjs <anim_raw dir> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { prune } from '@gltf-transform/functions';
import fs from 'node:fs';
const [RAW, OUT] = process.argv.slice(2);
// game clip name: [source file, from (s), to (s)]
const CLIPS = {
  pistol_idle: ['pistol_idle'], pistol_crouch_idle: ['pistol_kneeling_idle', 0, 3.0],
  pistol_walk_forward: ['pistol_walk'], pistol_walk_backward: ['pistol_walk_backward'], pistol_run_forward: ['pistol_run'], pistol_run_backward: ['pistol_run_backward'],
  pistol_strafe_left: ['pistol_strafe'], pistol_strafe_right: ['pistol_strafe_2'],
  beast_idle: ['mutant_breathing_idle'], beast_walk: ['mutant_walking'], beast_run: ['mutant_run'], beast_jump: ['mutant_jumping_2'],
  beast_punch: ['mutant_punch', 0.1, 0.9], beast_swipe: ['mutant_swiping', 1.0, 1.8], beast_leap: ['mutant_jump_attack', 0.3667, 2.7],
  beast_roar: ['mutant_roaring', 1.3, 3.3], beast_death: ['mutant_dying'],
  leap: ['jump_attack', 0.3667, 2.9], warcry: ['standing_taunt_battlecry', 0.1, 2.3], stab: ['stabbing', 0.5, 2.0],
  swing_side: ['standing_melee_attack_horizontal', 0.5333, 1.6], swing_down: ['standing_melee_attack_downward', 0.4, 1.5], tablet: ['standing_using_touchscreen_tablet', 2, 8],
};
const io = new NodeIO();
const base = await io.read(`${RAW}/mutant_breathing_idle.glb`), root = base.getRoot();
for (const a of root.listAnimations()) { for (const c of a.listChannels()) c.dispose(); for (const s of a.listSamplers()) s.dispose(); a.dispose(); }
const byName = new Map(root.listNodes().map((n) => [n.getName(), n])), buffer = root.listBuffers()[0];
let frames = 0;
for (const [name, [file, from = 0, to = 1e9]] of Object.entries(CLIPS)) {
  const src = (await io.read(`${RAW}/${file}.glb`)).getRoot().listAnimations()[0], anim = base.createAnimation(name);
  const times = new Map();
  for (const c of src.listChannels()) {
    const s = c.getSampler(), t = s.getInput().getArray(), o = s.getOutput().getArray(), node = byName.get(c.getTargetNode().getName()), path = c.getTargetPath();
    if (!node || path === 'scale') continue;
    const w = path === 'rotation' ? 4 : 3, idx = [];
    for (let i = 0; i < t.length; i++) if (t[i] >= from - 1e-4 && t[i] <= to + 1e-4) idx.push(i);
    if (idx.length < 2) continue;
    const t0 = t[idx[0]], key = idx.length + ':' + t0.toFixed(4);
    let time = times.get(key);
    if (!time) { time = base.createAccessor().setType('SCALAR').setArray(Float32Array.from(idx, (i) => t[i] - t0)).setBuffer(buffer); times.set(key, time); frames += idx.length; }
    let out;
    if (w === 4) { const q = new Int16Array(idx.length * 4); idx.forEach((i, k) => { for (let j = 0; j < 4; j++) q[k * 4 + j] = Math.round(Math.max(-1, Math.min(1, o[i * 4 + j])) * 32767); }); out = base.createAccessor().setType('VEC4').setArray(q).setNormalized(true).setBuffer(buffer); }
    else { const v = new Float32Array(idx.length * 3); idx.forEach((i, k) => { for (let j = 0; j < 3; j++) v[k * 3 + j] = o[i * 3 + j]; }); out = base.createAccessor().setType('VEC3').setArray(v).setBuffer(buffer); }
    const smp = base.createAnimationSampler().setInput(time).setOutput(out).setInterpolation('LINEAR');
    anim.addSampler(smp).addChannel(base.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(smp));
  }
}
await base.transform(prune());
await io.write(OUT, base);
console.log(Object.keys(CLIPS).length, 'clips,', frames, 'frames ->', fs.statSync(OUT).size, 'bytes');
