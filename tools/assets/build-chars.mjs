// Converts the raw Mixamo GLBs into compact game assets: LOD0 with 1K WebP textures, LOD1 geometry-only.
import { NodeIO } from '@gltf-transform/core';
import { EXTTextureWebP } from '@gltf-transform/extensions';
import { weld, simplify, textureCompress, prune, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
const io = new NodeIO().registerExtensions([EXTTextureWebP]);
await MeshoptSimplifier.ready;
const tris = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((a, p) => a + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0);
async function build(src, name, r0, r1) {
  for (const lod of [0, 1]) {
    const doc = await io.read(src);
    for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) { const m = p.getMaterial(); if (m && /eyelash/i.test(m.getName())) p.dispose(); }
    const before = tris(doc);
    await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: lod ? r1 : r0, error: lod ? 0.02 : 0.0008 }));
    if (lod) { for (const m of doc.getRoot().listMaterials()) { m.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null).setOcclusionTexture(null); } }
    else {
      await doc.transform(
        textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /baseColor/, resize: [1024, 1024], quality: 88 }),
        textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /normal/, resize: [1024, 1024], quality: 90 }),
        textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /metallicRoughness|emissive|occlusion/, resize: [512, 512], quality: 80 }),
      );
    }
    await doc.transform(lod ? dedup({ propertyTypes: ['accessors', 'meshes'] }) : dedup(), prune());
    const out = `out/${name}${lod ? '_lod' : ''}.glb`;
    await io.write(out, doc);
    console.log(out, 'tris', before, '->', tris(doc));
  }
}
await build('raw/Ch15.glb', 'vanguard', 0.5, 0.13);
await build('raw/Ch49.glb', 'infantry', 0.42, 0.1);
