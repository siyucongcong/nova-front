// Merges the Mixamo "Pro Rifle Pack" clips into one small GLB: one skeleton, one named animation per clip, 16-bit rotations.
import { NodeIO } from '@gltf-transform/core';
import { prune } from '@gltf-transform/functions';
import fs from 'node:fs';
const io = new NodeIO();
const names = fs.readdirSync('anim_raw').filter((f) => f.endsWith('.glb') && !f.startsWith('turn')).map((f) => f.slice(0, -4)).sort();
const base = await io.read('anim_raw/idle.glb'), root = base.getRoot();
for (const a of root.listAnimations()) { for (const c of a.listChannels()) c.dispose(); for (const s of a.listSamplers()) s.dispose(); a.dispose(); }
const byName = new Map(root.listNodes().map((n) => [n.getName(), n])), buffer = root.listBuffers()[0];
let frames = 0;
for (const name of names) {
  const src = (await io.read(`anim_raw/${name}.glb`)).getRoot().listAnimations()[0], anim = base.createAnimation(name);
  let time = null;
  for (const c of src.listChannels()) {
    const s = c.getSampler(), t = s.getInput().getArray(), o = s.getOutput().getArray(), node = byName.get(c.getTargetNode().getName()), path = c.getTargetPath();
    if (!node) continue;
    if (!time || time.getCount() !== t.length) { time = base.createAccessor().setType('SCALAR').setArray(new Float32Array(t)).setBuffer(buffer); frames += t.length; }
    let out;
    if (path === 'rotation') { const q = new Int16Array(o.length); for (let i = 0; i < o.length; i++) q[i] = Math.round(Math.max(-1, Math.min(1, o[i])) * 32767); out = base.createAccessor().setType('VEC4').setArray(q).setNormalized(true).setBuffer(buffer); }
    else out = base.createAccessor().setType('VEC3').setArray(new Float32Array(o)).setBuffer(buffer);
    const smp = base.createAnimationSampler().setInput(time).setOutput(out).setInterpolation('LINEAR');
    anim.addSampler(smp).addChannel(base.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(smp));
  }
}
await base.transform(prune());
await io.write('out/rifle_anims.glb', base);
console.log(names.length, 'clips,', frames, 'frames ->', fs.statSync('out/rifle_anims.glb').size, 'bytes');
console.log(names.join(' '));
