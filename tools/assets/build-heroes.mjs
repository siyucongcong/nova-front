// Converts the raw Mixamo hero GLBs (FBX2glTF output) into compact game assets: LOD0 with 1K WebP textures, LOD1 geometry-only.
// usage: node build-heroes.mjs <rawDir> <outDir>
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { EXTTextureWebP } from '@gltf-transform/extensions';
import { weld, simplify, textureCompress, prune, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
const [RAW, OUT] = process.argv.slice(2);
const io = new NodeIO().registerExtensions([EXTTextureWebP]);
await MeshoptSimplifier.ready;
const tris = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((a, p) => a + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0);
// name: [source, lod0 ratio, lod1 ratio, meshes to drop (regex on mesh or material name), texture size]
const HEROES = {
  falcon: ['swat', 0.85, 0.2, null, 1024],
  ravager: ['brute', 0.75, 0.16, /BattleAxe|Eyelash|Lashes|EyeSpec|Earring/i, 1024],
  beast: ['mutant', 1, 0.34, null, 1024],
  vulcan: ['heavy', 1, 0.34, null, 1024],
  forge: ['exo', 0.6, 0.13, /EyesSpec|Eye_Spec|HeadMask|Caruncula/i, 1024],
  phantom: ['akai', 1, 0.36, null, 1024],
};
for (const [name, [src, r0, r1, drop, tex]] of Object.entries(HEROES)) {
  for (const lod of [0, 1]) {
    const doc = await io.read(`${RAW}/${src}.glb`), root = doc.getRoot();
    for (const a of root.listAnimations()) { for (const c of a.listChannels()) c.dispose(); for (const s of a.listSamplers()) s.dispose(); a.dispose(); }
    for (const node of root.listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; for (const p of mesh.listPrimitives()) { const m = p.getMaterial(); if (drop && (drop.test(mesh.getName()) || (m && drop.test(m.getName())))) p.dispose(); } if (!mesh.listPrimitives().length) { node.setMesh(null); node.setSkin(null); } }
    for (const m of root.listMaterials()) { if (m.getAlphaMode() === 'BLEND') { m.setAlphaMode('MASK').setAlphaCutoff(0.4).setDoubleSided(true); const f = m.getBaseColorFactor(); m.setBaseColorFactor([f[0], f[1], f[2], 1]); } const t = m.getNormalTexture(); if (t && t.getSize() && t.getSize()[0] < 8) m.setNormalTexture(null); }
    const before = tris(doc);
    // LOD1: drop normals / tangents first so that hard-edged meshes weld into one surface the simplifier can collapse; smooth normals are rebuilt below
    if (lod) for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) { p.setAttribute('NORMAL', null); p.setAttribute('TANGENT', null); }
    await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: lod ? r1 : r0, error: lod ? 0.03 : 0.0008 }));
    if (lod) for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION').getArray(), idx = p.getIndices().getArray(), n = new Float32Array(pos.length);
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
      }
      for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
      p.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(n).setBuffer(root.listBuffers()[0]));
    }
    if (lod) { for (const m of root.listMaterials()) m.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null).setOcclusionTexture(null); }
    else {
      await doc.transform(
        textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /baseColor/, resize: [tex, tex], quality: 88 }),
        textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /normal/, resize: [tex, tex], quality: 90 }),
        textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /metallicRoughness|emissive|occlusion/, resize: [512, 512], quality: 80 }),
      );
    }
    await doc.transform(lod ? dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH] }) : dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), prune());
    const out = `${OUT}/${name}${lod ? '_lod' : ''}.glb`;
    await io.write(out, doc);
    console.log(out.split('/').pop(), 'tris', before, '->', tris(doc), 'mats', root.listMaterials().map((m) => m.getName()).join(','));
  }
}
