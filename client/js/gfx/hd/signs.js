// The Bund's signs: painted name boards, enamel plates, stone tablets, hanging shop signs on iron brackets, neon,
// pasted posters and adverts painted on walls. The lettering is artwork (drawn with ChatGPT's image generator, cut into
// four atlases by tools/assets/signs/build_signs.py), not text set by the game; this module makes the things the artwork
// sits on and says where they hang. Drawn on every quality setting (`low` loads the half-size atlases).
//   world.signs (shared/bund.js): { x, y, z, yaw, w, h, text, v: hanging sign, neon, wx: where its wall is }
// Nothing here collides. Rules kept for the flicker scan: a face lies 4 mm proud of its own backing and 1 cm or more
// off a wall, with a depth offset on top; nothing ends flush with a wall face it does not belong to.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '/shared/util.js';
import { SIGN_ATLAS } from './signs-atlas.js';

const DIR = '/assets/tex/';
// what the world generator calls a board → its artwork
const BOARD = {
  同福茶庄: 'tongfu', 瑞昌钟表: 'ruichang', 协和药房: 'xiehe', 永丰米号: 'yongfeng', 德兴面馆: 'dexing', 大东旅社: 'dadong', 华美照相: 'huamei', 鸿运典当: 'hongyun', 百乐咖啡: 'baile',
  万国书报: 'wanguo', 金鼎烟行: 'jinding', 美亚百货: 'meiya', 天禄茶楼: 'tianlu', 沪江布庄: 'hujiang', 和记五金: 'heji', 新光理发: 'xinguang', 老宝成银楼: 'laobaocheng', 泰昌南货: 'taichang',
  浦江总会: 'club', 汇通银行: 'bank', '海 关': 'customs', 滨江饭店: 'hotel', 华安大厦: 'huaan', 电车站: 'tram', 德安里: 'gate_dean', 福康里: 'gate_fukang', 永吉里: 'gate_yongji', 同和里: 'gate_tonghe', '军事重地 闲人免进': 'military',
};
// how each board is made: w = timber board in a moulded frame, k = bare plank, p = sheet-metal plate, s = stone tablet
const MAKE = {
  tongfu: 'w', ruichang: 'w', xiehe: 'p', yongfeng: 'k', dexing: 'w', dadong: 'p', huamei: 'w', hongyun: 'w', baile: 'p', wanguo: 'p', jinding: 'p', meiya: 'k', tianlu: 'w', hujiang: 'w', heji: 'p', xinguang: 'p',
  laobaocheng: 'w', taichang: 'k', club: 'p', bank: 's', customs: 's', hotel: 'p', huaan: 'p', tram: 'p', gate_dean: 's', gate_fukang: 's', gate_yongji: 's', gate_tonghe: 's', military: 'k',
};
const SHOPS = new Set(Object.values(BOARD).slice(0, 18));
// hanging signs: which trade a shop's name suggests, and the rest in turn
const PLAIN = ['v_nanbei', 'v_chouduan', 'v_zhongbiao', 'v_shenrong', 'v_yanjiu', 'v_bimo'];
const PLAIN_BY = [['布', 'v_chouduan'], ['钟表', 'v_zhongbiao'], ['药', 'v_shenrong'], ['烟', 'v_yanjiu'], ['书', 'v_bimo'], ['南货', 'v_nanbei'], ['米', 'v_nanbei']];
const NEON = ['n_fandian', 'n_wuting', 'n_xiyuan', 'n_jiujia', 'n_baihuo', 'n_cafe', 'n_zhaoxiang', 'n_lifa', 'n_lvshe', 'n_yaofang', 'n_zhongbiao', 'n_chalou'];
const NEON_BY = [['咖啡', 'n_cafe'], ['百货', 'n_baihuo'], ['茶', 'n_chalou'], ['钟表', 'n_zhongbiao'], ['药', 'n_yaofang'], ['旅社', 'n_lvshe'], ['照相', 'n_zhaoxiang'], ['理发', 'n_lifa'], ['面馆', 'n_jiujia']];
// the colour each neon sign throws on the wall and the road
const TINT = {
  n_baihuo: [1, 0.22, 0.16], n_cafe: [1, 0.42, 0.6], n_fandian: [1, 0.66, 0.2], n_wuting: [1, 0.25, 0.8], n_xiyuan: [0.35, 1, 0.4], n_zhaoxiang: [0.4, 0.72, 1],
  n_lifa: [1, 0.7, 0.7], n_jiujia: [1, 0.36, 0.2], n_lvshe: [0.35, 1, 0.45], n_yaofang: [0.6, 1, 0.75], n_zhongbiao: [0.3, 0.95, 0.9], n_chalou: [1, 0.6, 0.18],
};
const WOOD = [0.115, 0.082, 0.06], IRON = [0.055, 0.06, 0.066], STONE = [0.5, 0.48, 0.43], SHADE = [0.07, 0.17, 0.12], TIN = [0.2, 0.21, 0.22];

// ---------------------------------------------------------------------------------------------- textures
const loader = new THREE.TextureLoader(), cache = new Map();
/** one of the sign atlases ('a', 'p', 'n', 'nd'), loaded once; resolves to null if the file is missing */
export function signAtlas(key, gfx) {
  const lo = gfx && gfx.qualityName === 'low', id = key + (lo ? '_lo' : '');
  let p = cache.get(id);
  if (!p) cache.set(id, (p = new Promise((res) => loader.load(`${DIR}signs_${id}.webp`, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, (gfx && gfx.maxAniso) || 4); res(t); }, undefined, () => res(null)))));
  return p;
}
/** where a piece sits: [u0, v0, u1, v1, width / height, lying on its side] */
export const signRect = (key, name) => SIGN_ATLAS[key][name];

// ---------------------------------------------------------------------------------------------- geometry
const clean = (g, c) => {
  const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
  if (c) { const a = new Float32Array(n.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c[0]; a[i + 1] = c[1]; a[i + 2] = c[2]; } n.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
  return n;
};
const box = (c, sx, sy, sz, x = 0, y = 0, z = 0) => clean(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z), c);
const UP = new THREE.Vector3(0, 1, 0), va = new THREE.Vector3(), vb = new THREE.Vector3(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
const rod = (c, a, b, r = 0.012, seg = 6) => {
  va.set(...a); vb.set(...b); const d = vb.clone().sub(va), len = d.length();
  q.setFromUnitVectors(UP, d.normalize()); m4.compose(va.clone().add(vb).multiplyScalar(0.5), q, one);
  return clean(new THREE.CylinderGeometry(r, r, len, seg, 1, false).applyMatrix4(m4), c);
};
/** a piece of an atlas on a w x h rectangle in the xy plane, looking along +z */
function face(key, name, w, h, c) {
  const [u0, v0, u1, v1, , turned] = SIGN_ATLAS[key][name], g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) { const s = uv.getX(i), t = uv.getY(i); if (turned) uv.setXY(i, u0 + (u1 - u0) * (1 - t), v0 + (v1 - v0) * s); else uv.setXY(i, u0 + (u1 - u0) * s, v0 + (v1 - v0) * t); }
  return clean(g, c);
}
const aspect = (key, name) => SIGN_ATLAS[key][name][4];

/**
 * @param world  the Bund world (signs, pieces, buildings)
 * @param add    city.js's (geometry, material, castShadow) → mesh
 * @returns { night: [[material, emissive intensity at full night]], update(night, time) }
 */
export function hdSigns({ world, gfx, add }) {
  const YV = 1.2, rnd = mulberry32(1949);
  const lit = [], dim = [], neon = [], solid = [], bulbs = [], paper = [], glowG = [];
  const put = (list, g, s, dy = 0) => list.push(g.rotateY(s.yaw).translate(s.x, s.y + dy, s.z));

  // ---- a lamp on a swan neck over a board
  const lamp = (s, x, top, dy) => {
    put(solid, rod(IRON, [x, top + 0.04, -0.02], [x, top + 0.3, 0.1], 0.011), s, dy); put(solid, rod(IRON, [x, top + 0.3, 0.1], [x, top + 0.27, 0.3], 0.011), s, dy);
    put(solid, clean(new THREE.ConeGeometry(0.12, 0.1, 12, 1, true).rotateX(-0.5).translate(x, top + 0.25, 0.32), SHADE), s, dy);
    put(solid, box(IRON, 0.06, 0.09, 0.012, x, top + 0.06, -0.019), s, dy);
    put(bulbs, clean(new THREE.SphereGeometry(0.034, 8, 6).translate(x, top + 0.215, 0.305)), s, dy);
  };

  // ---- name boards
  let shopNo = 0;
  for (const s of world.signs) {
    if (s.v) continue;
    const name = BOARD[s.text]; if (!name) continue;
    const A = aspect('a', name), make = MAKE[name], shop = SHOPS.has(name) && s.h <= 0.55;
    // the artwork keeps its own proportions: as wide as the old board allowed, not taller than the wall has room for
    const hMax = shop ? 0.78 : name === 'tram' ? 0.5 : name.startsWith('gate') ? 0.64 : s.h * 1.45, h = Math.min(hMax, Math.min(s.w, shop ? 3.3 : s.w) / A), w = h * A, dy = shop ? 0.1 : 0;
    const isLit = shop ? shopNo++ % 3 !== 2 : name !== 'military';
    const t = make === 'p' ? 0.014 : make === 's' ? 0.03 : 0.04, zf = -0.02 + t + 0.004;       // backing from 2 cm behind the old board's plane; the face 4 mm proud of it
    put(isLit ? lit : dim, face('a', name, w, h).translate(0, 0, zf), s, dy);
    put(solid, box(make === 'p' ? TIN : make === 's' ? STONE : WOOD, w - 0.03, h - 0.03, t, 0, 0, -0.02 + t / 2), s, dy);
    if (make === 'w') {                                      // moulded frame: the side bars stand between the top and bottom ones
      const b = 0.05, d = t + 0.03, zc = -0.02 + d / 2;
      for (const sy of [-1, 1]) put(solid, box(WOOD, w + 0.05, b, d, 0, sy * (h / 2 - 0.004), zc), s, dy);
      for (const sx of [-1, 1]) put(solid, box(WOOD, b, h - b - 0.008, d + 0.004, sx * (w / 2 - 0.004), 0, zc), s, dy);
    } else if (make === 'p' || make === 'k') for (const sx of [-1, 1]) put(solid, box(IRON, 0.05, 0.09, 0.008, sx * w * 0.36, h / 2 + 0.02, -0.016), s, dy);      // the lugs it hangs by
    if (shop && isLit) { if (w > 2.7) { lamp(s, -w * 0.25, h / 2, dy); lamp(s, w * 0.25, h / 2, dy); } else lamp(s, 0, h / 2, dy); }
  }

  // ---- hanging signs: a board or a neon box between two iron arms let into the wall, a stay above
  let pi = 0, ni = 0, lastNeon = '';
  for (const s of world.signs) {
    if (!s.v) continue;
    let name;
    if (s.neon) { name = (NEON_BY.find(([k]) => s.text.includes(k)) || [])[1]; if (!name || name === lastNeon) { do name = NEON[ni++ % NEON.length]; while (name === lastNeon); } lastNeon = name; }
    else name = (PLAIN_BY.find(([k]) => s.text.includes(k)) || [])[1] || PLAIN[pi++ % PLAIN.length];
    const key = s.neon ? 'n' : 'a', A = aspect(key, name), h = Math.min(s.h, (1.12 * s.w) / A), w = h * A, T = s.neon ? 0.14 : 0.06;
    const body = s.neon ? IRON : WOOD;
    put(solid, box(body, w - 0.02, h - 0.02, T), s);
    for (const side of [1, -1]) { const g = face(key, name, w, h).translate(0, 0, T / 2 + 0.004); if (side < 0) g.rotateY(Math.PI); put(s.neon ? neon : dim, g, s); }
    const wx = s.wx ?? 0.7, sg = Math.sign(wx) || 1, far = -sg * (w / 2 + 0.05), yt = h / 2 + 0.08, yb = -h / 2 - 0.08;
    for (const y of [yt, yb]) {
      put(solid, box(IRON, Math.abs(wx - far), 0.035, 0.035, (wx + far) / 2, y, 0), s);
      put(solid, box(IRON, 0.014, 0.17, 0.11, wx - sg * 0.007, y, 0), s);
      for (const k of [-0.3, 0.3]) put(solid, box(IRON, 0.018, 0.085, 0.018, k * w, y - Math.sign(y) * 0.04, 0), s);
    }
    put(solid, rod(IRON, [wx, yt + 0.5, 0], [-sg * w * 0.28, yt, 0], 0.011), s); put(solid, box(IRON, 0.014, 0.12, 0.09, wx - sg * 0.007, yt + 0.5, 0), s);
    if (s.neon) {
      const c = TINT[name] || [1, 0.7, 0.5];
      // the glow about the tubes (both sides), the wash on the wall the sign hangs from
      for (const side of [1, -1]) { const g = clean(new THREE.PlaneGeometry(w + 1.5, h + 1.5).translate(0, 0, T / 2 + 0.03), c.map((v) => v * 0.42)); if (side < 0) g.rotateY(Math.PI); put(glowG, g, s); }
      put(glowG, clean(new THREE.PlaneGeometry(2.9, h + 2.4).rotateY(-sg * Math.PI / 2).translate(wx - sg * 0.035, 0, 0), c.map((v) => v * 0.3)), s);
      const ca = Math.cos(s.yaw), sa = Math.sin(s.yaw);       // and its colour pooled on the paving below, a little out from the wall
      glowG.push(clean(new THREE.PlaneGeometry(5.2, 5.2).rotateX(-Math.PI / 2).translate(s.x - sg * 0.8 * ca, YV + 0.036, s.z + sg * 0.8 * sa), c.map((v) => v * 0.2)));
    }
  }

  // ---- paper and paint on the walls. A spot is used only if one wall face carries all of it and nothing stands on it there.
  const flat = world.pieces.filter((p) => p.k === 'box').map((p) => { const r = Math.abs(p.yaw || 0) > 1e-6 || p.tilt ? Math.hypot(p.sx, p.sz) / 2 : 0; return { x0: p.x - (r || p.sx / 2), x1: p.x + (r || p.sx / 2), y0: p.y - p.sy / 2, y1: p.y + p.sy / 2, z0: p.z - (r || p.sz / 2), z1: p.z + (r || p.sz / 2), sq: !r }; });
  // ax 'z': the wall face is the plane z = at, looking along out (±1); u runs along x. ax 'x': the plane x = at, u along z.
  const free = (ax, at, out, u0, u1, y0, y1) => {
    let owner = false;
    for (const b of flat) {
      const [a0, a1, n0, n1] = ax === 'z' ? [b.x0, b.x1, b.z0, b.z1] : [b.z0, b.z1, b.x0, b.x1];
      if (a1 <= u0 || a0 >= u1 || b.y1 <= y0 || b.y0 >= y1) continue;
      const fc = out > 0 ? n1 : n0;
      if (b.sq && Math.abs(fc - at) < 0.012 && a0 <= u0 - 0.02 && a1 >= u1 + 0.02 && b.y0 <= y0 - 0.02 && b.y1 >= y1 + 0.02) { owner = true; continue; }
      const f0 = Math.min(at + out * 0.006, at + out * 0.5), f1 = Math.max(at + out * 0.006, at + out * 0.5);
      if (n1 > f0 && n0 < f1) return false;                 // something stands in front of the wall here (a window, a frame, a pipe, the next wall)
    }
    return owner;
  };
  const stick = (name, ax, at, out, u, y, w, lift = 0.012, roll = 0, clear = 0.04) => {          // clear: bare wall kept to its left and right (open shutters are not world pieces)
    const h = w / aspect('p', name);
    if (!free(ax, at, out, u - w / 2 - clear, u + w / 2 + clear, y - h / 2 - 0.04, y + h / 2 + 0.04)) return false;
    const g = face('p', name, w, h); if (roll) g.rotateZ(roll);
    if (ax === 'z') g.rotateY(out > 0 ? 0 : Math.PI).translate(u, y, at + out * lift); else g.rotateY(out * Math.PI / 2).translate(at + out * lift, y, u);
    paper.push(g); return true;
  };
  const POSTERS = ['p_jinding', 'p_meiya', 'p_tianlu', 'p_baile'], PAINTED = ['w_jinding', 'w_xiehe', 'w_dadong'];
  let wi = 0, bi = 0;
  // adverts painted on the backs of the big houses, where the lane behind them leaves the wall bare
  for (const b of world.buildings) {
    if (b.kind === 'shop' || b.kind === 'lilong') continue;
    const x0 = b.x - b.w / 2, z0 = b.z - b.d / 2;
    place: for (const f of [bi++ % 2 ? 0.73 : 0.27]) for (const [w, y] of [[5.2, YV + 3.0], [4.4, YV + 2.7], [3.6, YV + 2.5]]) for (const dx of [0, 1.5, -1.5, 3, -3]) if (stick(PAINTED[wi % 3], 'z', z0, -1, x0 + b.w * f + dx, y, w, 0.01, 0, 0.7)) { wi++; break place; }
  }
  // in the lanes (world.bills, shared/lilong.js says where: gable ends, the walls that close a lane, yard walls): a painted
  // advert, or bills pasted one beside the other. (There `ax: 'x'` is a wall that runs along x: the plane z = at.)
  for (const b of world.bills || []) {
    const ax = b.ax === 'x' ? 'z' : 'x';
    if (b.kind === 'paint') { for (const w of [b.w, b.w * 0.78, b.w * 0.6]) if (w >= 1.2 && stick(PAINTED[wi % 3], ax, b.at, b.out, b.c, b.y, w, 0.01, 0, 0.05)) { wi++; break; } }
    else { const r = rnd(), k = Math.floor(rnd() * 4), roll = (rnd() - 0.5) * 0.07; stick(POSTERS[k], ax, b.at, b.out, b.c, b.y + (r - 0.5) * 0.12, b.w, 0.012, roll); }
  }
  // bills on the boarded-up fronts in Nanking Road
  for (const [at, out] of [[42.06, 1], [53.94, -1]]) for (let z = -86, j = 0; z < -50; z += 5.2, j++) {
    const k0 = Math.floor(rnd() * 4), n = 1 + Math.floor(rnd() * 3), u0 = z - 1.35 + rnd() * 0.5;
    for (let i = 0; i < n; i++) stick(POSTERS[(k0 + i * (1 + (j & 1))) % 4], 'x', at, out, u0 + i * 0.86, YV + 1.6 + (rnd() - 0.5) * 0.3, 0.72, 0.012, (rnd() - 0.5) * 0.08);
  }

  // ---- shop showcases in the arcade (world.cases: a board let into the wall): a painted frame, two bills behind glass, a strip of light at night
  const show = [], panes = [], GREEN = [0.05, 0.11, 0.09];
  let ci = 0;
  for (const c of world.cases || []) {
    const H = c.y1 - c.y0, ym = (c.y0 + c.y1) / 2, o = c.out, xf = c.x + o * 0.075, D = 0.15, b = 0.07;      // the frame stands 15 cm off the wall
    for (const y of [c.y0 + b / 2, c.y1 - b / 2]) solid.push(box(GREEN, D, b, c.w + 0.02, xf, y, c.z));
    for (const sz of [-1, 0, 1]) solid.push(box(GREEN, sz ? D : D - 0.03, H - 2 * b + 0.01, sz ? b : 0.05, sz ? xf : xf - o * 0.015, ym, c.z + sz * (c.w / 2 - b / 2 + 0.01)));
    solid.push(box(GREEN, D + 0.07, 0.05, c.w + 0.16, xf + o * 0.035, c.y0 - 0.025, c.z)); solid.push(box(GREEN, D + 0.05, 0.07, c.w + 0.12, xf + o * 0.025, c.y1 + 0.035, c.z));
    const pane = (c.w - 2 * b) / 2, pw = Math.min(pane - 0.16, (H - 2 * b - 0.14) * aspect('p', 'p_jinding'));
    for (const sz of [-1, 1]) {
      const name = POSTERS[ci++ % 4], g = face('p', name, pw, pw / aspect('p', name));
      show.push(g.rotateY(o * Math.PI / 2).translate(c.x + o * 0.036, ym, c.z + sz * pane / 2));
    }
    panes.push(new THREE.PlaneGeometry(c.w - 2 * b + 0.02, H - 2 * b + 0.02).rotateY(o * Math.PI / 2).translate(c.x + o * 0.13, ym, c.z));
  }

  // ---------------------------------------------------------------------------------------------- materials, meshes
  const mg = (l) => mergeGeometries(l);
  const PO = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 };
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, ...o });
  const mLit = std({ alphaTest: 0.5, emissive: new THREE.Color(1, 0.84, 0.62), emissiveIntensity: 0, ...PO }), mDim = std({ alphaTest: 0.5, emissive: new THREE.Color(0.75, 0.8, 1), emissiveIntensity: 0, ...PO });
  const mNeon = std({ roughness: 0.45, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0, ...PO });
  const mSolid = std({ vertexColors: true, roughness: 0.62, metalness: 0.2, side: THREE.DoubleSide });
  const mBulb = std({ color: 0xfff1d0, emissive: new THREE.Color(1, 0.82, 0.55), emissiveIntensity: 0, roughness: 0.3 });
  const mPaper = std({ roughness: 0.93, transparent: true, depthWrite: false, ...PO, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  const mShow = std({ roughness: 0.9, transparent: true, depthWrite: false, emissive: new THREE.Color(1, 0.86, 0.66), emissiveIntensity: 0, ...PO }), mPane = std({ color: 0xa9c0c2, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.13, depthWrite: false });
  // soft round falloff for the neon's glow
  const GS = 64, gd = new Uint8Array(GS * GS * 4);
  for (let y = 0; y < GS; y++) for (let x = 0; x < GS; x++) { const r = Math.hypot((x + 0.5) / GS - 0.5, (y + 0.5) / GS - 0.5) * 2, v = Math.max(0, 1 - r), k = Math.round(255 * v * v * (3 - 2 * v) * (0.35 + 0.65 * v)), o = (y * GS + x) * 4; gd[o] = gd[o + 1] = gd[o + 2] = k; gd[o + 3] = 255; }
  const gt = new THREE.DataTexture(gd, GS, GS); gt.colorSpace = THREE.SRGBColorSpace; gt.magFilter = gt.minFilter = THREE.LinearFilter; gt.needsUpdate = true;
  const mGlow = new THREE.MeshBasicMaterial({ map: gt, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, fog: false, ...PO });

  const meshes = [];
  const mesh = (list, mat, shadow = false, order = 0) => { if (!list.length) return null; const m = add(mg(list), mat, shadow); m.visible = false; if (order) m.renderOrder = order; meshes.push(m); return m; };
  const fLit = mesh(lit, mLit), fDim = mesh(dim, mDim), fNeon = mesh(neon, mNeon), fPaper = mesh(paper, mPaper, false, 2);
  const fShow = mesh(show, mShow, false, 2), fPane = mesh(panes.map((g) => clean(g)), mPane, false, 3); if (fPane) fPane.visible = true;
  const sld = mesh(solid, mSolid, true), blb = mesh(bulbs, mBulb), glw = mesh(glowG, mGlow, false, 4);
  if (sld) sld.visible = true; if (blb) blb.visible = true; if (glw) { glw.visible = true; glw.receiveShadow = false; }
  // faces appear when their artwork has arrived (a board without it stays a blank backing)
  signAtlas('a', gfx).then((t) => { if (!t) return; for (const m of [mLit, mDim]) { m.map = t; m.emissiveMap = t; m.needsUpdate = true; } if (fLit) fLit.visible = true; if (fDim) fDim.visible = true; });
  signAtlas('p', gfx).then((t) => { if (!t) return; for (const m of [mPaper, mShow]) { m.map = t; m.needsUpdate = true; } mShow.emissiveMap = t; if (fPaper) fPaper.visible = true; if (fShow) fShow.visible = true; });
  Promise.all([signAtlas('nd', gfx), signAtlas('n', gfx)]).then(([d, e]) => { if (!d || !e) return; mNeon.map = d; mNeon.emissiveMap = e; mNeon.needsUpdate = true; if (fNeon) fNeon.visible = true; });

  return {
    night: [[mLit, 0.5], [mDim, 0.06], [mNeon, 3.0], [mBulb, 3.4], [mShow, 0.4]],
    count: { boards: lit.length + dim.length, neon: neon.length / 2, bills: paper.length },
    update(n, time) { mGlow.opacity = n * (0.9 + 0.1 * Math.sin(time * 11) * Math.sin(time * 3.7)); if (glw) glw.visible = n > 0.02; },
  };
}
