// AR-15 by IVA (Sketchfab, CC BY 4.0) -> game rifle: magnifier removed, scaled to metres with the bore on the origin axis, muzzle toward -Z.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { weld, simplify, textureCompress, prune, dedup, getBounds } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
const S = 0.042, BORE_Y = 0.767;
for (const lod of [0, 1]) {
  const doc = await io.read(process.argv[2]), root = doc.getRoot(), scene = root.listScenes()[0];
  for (const n of root.listNodes()) if (/^(Scope|Glass_scope|Switch_scope|EOTech_Sight_Glass)/.test(n.getName())) n.dispose();
  for (const e of root.listExtensionsUsed()) if (e.extensionName !== 'EXT_texture_webp') e.dispose();
  const wrap = doc.createNode('rifle').setScale([S, S, S]).setTranslation([0, -BORE_Y * S, 0]);
  for (const c of scene.listChildren()) wrap.addChild(c);
  scene.addChild(wrap);
  for (const n of root.listNodes()) n.setName(n.getName().replace(/_low_texture.*$/, ''));
  if (lod) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.07, error: 0.08 }));
  const sz = lod ? 512 : 1024;
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [sz, sz], quality: lod ? 82 : 90 }), dedup(), prune());
  let tris = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
  const b = getBounds(scene);
  await io.write(`out/rifle${lod ? '_lod' : ''}.glb`, doc);
  console.log(lod, 'tris', tris, 'bounds', b.min.map((x) => +x.toFixed(3)), b.max.map((x) => +x.toFixed(3)), 'mats', root.listMaterials().map((m) => [m.getName(), m.getMetallicFactor(), m.getRoughnessFactor(), !!m.getMetallicRoughnessTexture(), !!m.getNormalTexture(), !!m.getOcclusionTexture()].join('/')));
}
