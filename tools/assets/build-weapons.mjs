// Converts the downloaded weapon / prop models (Sketchfab GLB, see README for authors and licences) into game assets.
// Every model is baked into "gun space": metres, muzzle (or tip / front) toward -Z, +Y up, the bore (or main axis) on x = y = 0.
// Node transforms and skins are baked into the vertices, meshes are regrouped into named parts (body, mag, bolt, spin ...),
// textures are re-encoded as WebP. Two files per model: <name>.glb (first person) and <name>_lod.glb (third person).
// usage: node build-weapons.mjs <downloadDir> <outDir> [name ...]
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, textureCompress, prune, dedup, metalRough, getBounds, normals } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [SRC, OUT, ...ONLY] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;

// axes: where the model's own +X, +Y, +Z go in gun space (after its node transforms), e.g. ['x', 'y', '-z'] turns it about.
// size: length of the model along the gun's Z after scaling (metres). centre: how x / y are centred — a box { z: [a, b] } in
//   scaled, re-oriented space whose vertices give the bore centre, or explicit [x, y]. z0: fraction of the length (0 = front)
//   that becomes z = 0. parts: [regex on the node / joint / material name, part name] — first match wins, default 'body'.
// drop: regex of nodes / materials to leave out. tex: texture size (first person); lod: [triangle ratio, texture size].
const yaw180 = ['-x', 'y', '-z'];
const MODELS = {
  sniper: { file: 'sniper.glb', axes: yaw180, size: 1.26, centre: { z: [-0.9, -0.84], of: /^base/ }, zero: /^trigger/, parts: [[/^(bolt|boltback)_/, 'bolt'], [/^(mag|bullet)_/, 'mag']], tex: 1024, lod: [0.14, 512] },
  shotgun: { file: 'the_franchi_spas-12.glb', axes: ['x', 'y', 'z'], size: 1.04, centre: { z: [-0.5, -0.46] }, zero: 0.52, dropBox: [[0.04, -1, -1], [1, -0.09, 1]], tex: 1024, lod: [0.1, 512] },
  minigun: { file: 'm134_handheld_minigun.glb', axes: yaw180, size: 0.98, centre: { z: [-0.5, -0.1], of: /^stvol/ }, zero: /^kurok/, parts: [[/^(stvol|block_stvolov|kozhuh)_/, 'spin']], tex: 1024, lod: [0.25, 512] },
  launcher: { file: 'rpg_7__free_model.glb', axes: ['x', 'y', 'z'], size: 0.95, centre: { z: [0.74, 0.78], of: /black_metal/ }, zero: /with_metal/, drop: /rocket/, tex: 512, lod: [0.12, 256] },
  rocket: { file: 'rpg_7__free_model.glb', axes: ['x', 'y', 'z'], size: 0.62, keep: /rocket/, centre: 'bbox', zero: 0.5, tex: 512, lod: [0.12, 256] },
  smg: { file: 'krsv_vector.glb', axes: yaw180, size: 0.7, centre: { z: [-0.2, -0.165] }, zero: 0.36, tex: 1024, lod: [0.14, 512] },
  pistol: { file: 'socom_mk23_w_suppressor.glb', axes: yaw180, size: 0.4, centre: { z: [-0.25, -0.12], of: /SILENCER/ }, zero: /^TRIGGER/, joints: true, drop: /Bullet/, parts: [[/^SLIDE/, 'slide'], [/^(MAG|BULLETS)/, 'mag']], tex: 512, lod: [0.25, 256] },
  turret: { file: 'sentry_turret_-_darwin_auto_cannon.glb', axes: ['-z', 'y', 'x'], size: 1.45, centre: 'split', zero: 0, split: 'turret', tex: 1024, lod: [0.3, 512] },
  drone: { file: 'fpv-dron_nonstop.glb', axes: ['x', 'y', 'z'], size: 0.62, centre: 'bbox', zero: 0.5, tex: 1024, lod: [0.12, 512] },
  blade: { file: 'stiletto.glb', axes: ['z', '-x', 'y'], size: 0.34, centre: 'bbox', zero: 0.72, tex: 512, lod: [0.08, 256], lodErr: 0.05, flat: true, ratio0: 0.3 },
  wrench: { file: 'pipe_wrench.glb', axes: ['y', '-x', 'z'], size: 0.42, centre: 'bbox', zero: 0.8, tex: 512, lod: [0.1, 256] },
  empnade: { file: 'emp_grenade_prototype.glb', axes: ['x', '-z', 'y'], size: 0.17, centre: 'bbox', zero: 0.5, tex: 512, lod: [0.5, 256] },
};

// ---- small 4x4 helpers (column-major, like glTF)
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const tp = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
const td = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
const axisVec = (a) => { const s = a[0] === '-' ? -1 : 1, k = 'xyz'.indexOf(a[a.length - 1]), v = [0, 0, 0]; v[k] = s; return v; };
const tris = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((a, p) => a + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0);

async function build(name, cfg, lod) {
  const doc = await io.read(`${SRC}/${cfg.file}`), root = doc.getRoot(), scene = root.listScenes()[0], buffer = root.listBuffers()[0];
  await doc.transform(metalRough());
  // orientation: columns are where the model's axes go
  const ax = cfg.axes.map(axisVec), G0 = [ax[0][0], ax[0][1], ax[0][2], 0, ax[1][0], ax[1][1], ax[1][2], 0, ax[2][0], ax[2][1], ax[2][2], 0, 0, 0, 0, 1];
  // 1. bake every mesh node (and skin) into re-oriented model space, tagging each vertex group with its part
  const groups = [];   // { part, mat, pos, nor, uv, tan, idx, key }
  for (const node of root.listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const skin = node.getSkin(), W = node.getWorldMatrix();
    let JM = null, jn = null;
    if (skin) { const ibm = skin.getInverseBindMatrices(), js = skin.listJoints(); jn = js.map((j) => j.getName()); JM = js.map((j, i) => mul(j.getWorldMatrix(), ibm ? ibm.getElement(i, []) : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])); }
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial(), mname = mat ? mat.getName() : '';
      if (cfg.drop && (cfg.drop.test(node.getName()) || cfg.drop.test(mname))) continue;
      if (cfg.keep && !(cfg.keep.test(node.getName()) || cfg.keep.test(mname))) continue;
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), UV = prim.getAttribute('TEXCOORD_0'), J = prim.getAttribute('JOINTS_0'), WT = prim.getAttribute('WEIGHTS_0');
      const n = P.getCount(), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = UV ? new Float32Array(n * 2) : null, vpart = new Array(n);
      const partOf = (s) => { for (const [re, p] of cfg.parts || []) if (re.test(s)) return p; return 'body'; };
      const nodePart = partOf(node.getName()) !== 'body' ? partOf(node.getName()) : partOf(mname);
      const a = [], b = [], w = [], t = [];
      for (let i = 0; i < n; i++) {
        P.getElement(i, a); if (N) N.getElement(i, b); else b[0] = b[1] = 0, b[2] = 1;
        let p, q, part = nodePart;
        if (JM) {
          J.getElement(i, t); WT.getElement(i, w); p = [0, 0, 0]; q = [0, 0, 0]; let best = 0, bw = -1;
          for (let k = 0; k < 4; k++) { if (!(w[k] > 0)) continue; const m = JM[t[k]], pp = tp(m, a[0], a[1], a[2]), qq = td(m, b[0], b[1], b[2]); for (let c = 0; c < 3; c++) { p[c] += pp[c] * w[k]; q[c] += qq[c] * w[k]; } if (w[k] > bw) { bw = w[k]; best = t[k]; } }
          if (cfg.joints) part = partOf(jn[best]);
        } else { p = tp(W, a[0], a[1], a[2]); q = td(W, b[0], b[1], b[2]); }
        p = td(G0, p[0], p[1], p[2]); q = td(G0, q[0], q[1], q[2]);
        const l = Math.hypot(q[0], q[1], q[2]) || 1;
        pos.set(p, i * 3); nor.set([q[0] / l, q[1] / l, q[2] / l], i * 3); if (uv) { UV.getElement(i, a); uv[i * 2] = a[0]; uv[i * 2 + 1] = a[1]; }
        vpart[i] = part;
      }
      const idx = prim.getIndices() ? Array.from(prim.getIndices().getArray()) : Array.from({ length: n }, (_, i) => i);
      // split triangles by part (a triangle belongs to the part of its first vertex)
      const byPart = new Map();
      for (let i = 0; i < idx.length; i += 3) { const p = vpart[idx[i]]; if (!byPart.has(p)) byPart.set(p, []); byPart.get(p).push(idx[i], idx[i + 1], idx[i + 2]); }
      for (const [part, list] of byPart) groups.push({ part, mat, pos, nor, uv, idx: list, src: node.getName() });
    }
  }
  if (!groups.length) throw new Error(name + ': nothing left');
  // 2. scale so the length along Z is cfg.size, then centre
  const used = (g, fn) => { const seen = new Set(g.idx); for (const i of seen) fn(g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]); };
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const g of groups) used(g, (x, y, z) => { mn = [Math.min(mn[0], x), Math.min(mn[1], y), Math.min(mn[2], z)]; mx = [Math.max(mx[0], x), Math.max(mx[1], y), Math.max(mx[2], z)]; });
  const s = cfg.size / (cfg.sizeAxis === 'y' ? mx[1] - mn[1] : mx[2] - mn[2]);
  // z = 0: a fraction of the length from the front, or the centre of a named node
  let z0;
  if (typeof cfg.zero === 'number') z0 = mn[2] + (mx[2] - mn[2]) * cfg.zero;
  else { let a = 1e9, b = -1e9; for (const g of groups) if (cfg.zero.test(g.src) || (cfg.joints && cfg.zero.test(g.part))) used(g, (x, y, z) => { a = Math.min(a, z); b = Math.max(b, z); }); if (a > b) { console.warn(name, 'zero node not found'); z0 = (mn[2] + mx[2]) / 2; } else z0 = (a + b) / 2; }
  let cx = (mn[0] + mx[0]) / 2, cy = (mn[1] + mx[1]) / 2;
  if (cfg.centre === 'split') { cx = cy = 0; cy = mn[1]; cx = 0; }
  else if (Array.isArray(cfg.centre)) { cx = cfg.centre[0] / s; cy = cfg.centre[1] / s; }
  else if (cfg.centre && cfg.centre.z) {
    let a = [1e9, 1e9], b = [-1e9, -1e9], cnt = 0;
    for (const g of groups) { if (cfg.centre.of && !cfg.centre.of.test(g.src) && !cfg.centre.of.test(g.mat ? g.mat.getName() : '')) continue; used(g, (x, y, z) => { const zz = (z - z0) * s; if (zz < cfg.centre.z[0] || zz > cfg.centre.z[1]) return; cnt++; a = [Math.min(a[0], x), Math.min(a[1], y)]; b = [Math.max(b[0], x), Math.max(b[1], y)]; }); }
    if (!cnt) console.warn(name, 'bore box is empty'); else { cx = (a[0] + b[0]) / 2; cy = (a[1] + b[1]) / 2; console.log(`  ${name}: bore measured from ${cnt} vertices, radius ${(((b[0] - a[0]) / 2) * s).toFixed(4)} x ${(((b[1] - a[1]) / 2) * s).toFixed(4)}`); }
  }
  for (const g of groups) if (!g.done) { g.done = true; const seenArr = g.pos; if (seenArr.__scaled) continue; seenArr.__scaled = true; for (let i = 0; i < seenArr.length; i += 3) { seenArr[i] = (seenArr[i] - cx) * s; seenArr[i + 1] = (seenArr[i + 1] - cy) * s; seenArr[i + 2] = (seenArr[i + 2] - z0) * s; } }
  // 3. the sentry turret is one mesh: cut it into the fixed base and the head that turns (connected pieces by height)
  if (cfg.dropBox) { const [a, b] = cfg.dropBox; for (const g of groups) { const keep = []; for (let i = 0; i < g.idx.length; i += 3) { const j = g.idx[i] * 3, x = g.pos[j], y = g.pos[j + 1], z = g.pos[j + 2]; if (x > a[0] && x < b[0] && y > a[1] && y < b[1] && z > a[2] && z < b[2]) continue; keep.push(g.idx[i], g.idx[i + 1], g.idx[i + 2]); } g.idx = keep; } }
  if (cfg.split === 'turret') splitTurret(groups, cfg.size);
  // 4. write out: one node per part and material, compacted vertex buffers
  for (const n of scene.listChildren()) scene.removeChild(n);
  for (const n of root.listNodes()) n.dispose(); for (const m of root.listMeshes()) m.dispose(); for (const k of root.listSkins()) k.dispose(); for (const a of root.listAccessors()) a.dispose();
  for (const a of root.listAnimations()) a.dispose();
  const merged = new Map();
  for (const g of groups) { const k = g.part + '|' + (g.mat ? g.mat.getName() : ''); if (!merged.has(k)) merged.set(k, { part: g.part, mat: g.mat, pos: [], nor: [], uv: [], idx: [], hasUv: !!g.uv }); const m = merged.get(k), map = new Map(); for (const i of g.idx) { let j = map.get(i); if (j === undefined) { j = m.pos.length / 3; map.set(i, j); m.pos.push(g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]); m.nor.push(g.nor[i * 3], g.nor[i * 3 + 1], g.nor[i * 3 + 2]); if (g.uv) m.uv.push(g.uv[i * 2], g.uv[i * 2 + 1]); else m.uv.push(0, 0); } m.idx.push(j); } }
  for (const m of merged.values()) {
    const prim = doc.createPrimitive().setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(m.pos)).setBuffer(buffer)).setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(m.nor)).setBuffer(buffer))
      .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(m.uv)).setBuffer(buffer)).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(m.idx)).setBuffer(buffer));
    if (m.mat) { prim.setMaterial(m.mat); if (m.mat.getAlphaMode() === 'BLEND') m.mat.setAlphaMode('OPAQUE'); m.mat.setDoubleSided(false); }
    scene.addChild(doc.createNode(m.part).setMesh(doc.createMesh(m.part).addPrimitive(prim)));
  }
  for (const e of root.listExtensionsUsed()) if (!/webp/.test(e.extensionName)) e.dispose();
  const before = tris(doc);
  // flat: a model exported with one normal per face corner – drop the normals so that weld() can join the vertices, simplify, then smooth
  if (cfg.flat) for (const m of root.listMeshes()) for (const p of m.listPrimitives()) p.setAttribute('NORMAL', null);
  const ratio = lod ? cfg.lod[0] : cfg.ratio0;
  if (ratio) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: cfg.lodErr || 0.02, lockBorder: false }));
  else await doc.transform(weld());
  if (cfg.flat) await doc.transform(normals({ overwrite: true }));
  const sz = lod ? cfg.lod[1] : cfg.tex;
  for (const m of root.listMaterials()) { if (lod) m.setOcclusionTexture(null).setEmissiveTexture(null).setEmissiveFactor([0, 0, 0]); const t = m.getNormalTexture(); if (lod && sz <= 256) m.setNormalTexture(null); }
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /baseColor|emissive/, resize: [sz, sz], quality: 88 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /normal/, resize: [sz, sz], quality: 90 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /metallicRoughness|occlusion/, resize: [Math.min(sz, 512), Math.min(sz, 512)], quality: 82 }),
    dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), prune());
  const file = `${OUT}/${name}${lod ? '_lod' : ''}.glb`;
  await io.write(file, doc);
  const b = getBounds(scene), f = (v) => v.map((x) => +x.toFixed(3)).join(' ');
  console.log(`${file.split('/').pop().padEnd(18)} tris ${before} -> ${tris(doc)}  bounds [${f(b.min)}] [${f(b.max)}]  parts ${[...new Set([...merged.values()].map((m) => m.part))].join(',')}`);
}

// Connected pieces of the turret mesh whose lowest point is above the base box (and the swivel under them) turn with the gun.
function splitTurret(groups, size) {
  const CUT = TURRET_CUT * size / 1.7;
  const out = [];
  for (const g of groups) {
    const n = g.pos.length / 3, parent = new Int32Array(n).map((_, i) => i), find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    // vertices at the same place are one vertex (the mesh is split along UV seams)
    const key = new Map();
    for (let i = 0; i < n; i++) { const k = Math.round(g.pos[i * 3] * 2000) + '_' + Math.round(g.pos[i * 3 + 1] * 2000) + '_' + Math.round(g.pos[i * 3 + 2] * 2000); const j = key.get(k); if (j === undefined) key.set(k, i); else parent[find(i)] = find(j); }
    for (let i = 0; i < g.idx.length; i += 3) { const a = find(g.idx[i]), b = find(g.idx[i + 1]), c = find(g.idx[i + 2]); parent[b] = a; parent[find(c)] = a; }
    const lo = new Map(), hi = new Map(), cnt = new Map();
    for (const i of new Set(g.idx)) { const r = find(i), y = g.pos[i * 3 + 1]; lo.set(r, Math.min(lo.get(r) ?? 1e9, y)); hi.set(r, Math.max(hi.get(r) ?? -1e9, y)); cnt.set(r, (cnt.get(r) || 0) + 1); }
    const rows = [...lo.keys()].map((r) => ({ r, lo: lo.get(r), hi: hi.get(r), n: cnt.get(r) })).sort((a, b) => a.lo - b.lo);
    
    const head = [], base = [];
    for (let i = 0; i < g.idx.length; i += 3) (lo.get(find(g.idx[i])) > CUT ? head : base).push(g.idx[i], g.idx[i + 1], g.idx[i + 2]);
    const ring = rows.filter((p) => p.lo > CUT * 0.7 && p.lo <= CUT).sort((a, b) => b.n - a.n)[0];
    if (ring && !g.pos.__pivot) { g.pos.__pivot = true; let a = [1e9, 1e9], b = [-1e9, -1e9]; for (const i of new Set(g.idx)) if (find(i) === ring.r) { a = [Math.min(a[0], g.pos[i * 3]), Math.min(a[1], g.pos[i * 3 + 2])]; b = [Math.max(b[0], g.pos[i * 3]), Math.max(b[1], g.pos[i * 3 + 2])]; } const px = (a[0] + b[0]) / 2, pz = (a[1] + b[1]) / 2; console.log('  turret pivot', px.toFixed(3), pz.toFixed(3), 'ring', ring.lo.toFixed(3), ring.hi.toFixed(3), 'r', ((b[0] - a[0]) / 2).toFixed(3)); for (let i = 0; i < g.pos.length; i += 3) { g.pos[i] -= px; g.pos[i + 2] -= pz; } }
    out.push({ ...g, part: 'base', idx: base }, { ...g, part: 'head', idx: head });
  }
  groups.length = 0; groups.push(...out.filter((g) => g.idx.length));
}
const TURRET_CUT = +(process.env.TURRET_CUT || 0.42);

for (const [name, cfg] of Object.entries(MODELS)) { if (ONLY.length && !ONLY.includes(name)) continue; for (const lod of [0, 1]) await build(name, cfg, lod); }
