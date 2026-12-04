# Builds the Bund's sign atlases from the sheets ChatGPT drew (sheet_*.webp in this folder).
#   python3 build_signs.py <out assets dir> <out js file>
# Out: signs_a.webp (name boards, hanging signs), signs_p.webp (posters, painted wall adverts),
#      signs_n.webp (neon, lit) + signs_nd.webp (the same neon by day), each with a half-size *_lo twin for the low
#      quality setting, and signs-atlas.js: where each piece sits ([u0, v0, u1, v1, width / height, turned]).
import sys, os, json
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from seg import rects, spans

HERE = os.path.dirname(os.path.abspath(__file__))
OUT, JS = sys.argv[1], sys.argv[2]
G = 4                                                     # gutter round every piece (pixels)

def sheet(n): return Image.open(os.path.join(HERE, f'sheet_{n}.webp')).convert('RGB')

def cut(img, r, pad=3, thresh=30, soft=0.0, max_gone=0.2):
    """one piece with its background made transparent (flood from the border), colours bled outwards under the alpha"""
    x0, y0, x1, y1 = r
    box = (max(0, x0 - pad), max(0, y0 - pad), min(img.width, x1 + pad), min(img.height, y1 + pad))
    c = img.crop(box); w, h = c.size
    bg = tuple(int(v) for v in np.asarray(img).reshape(-1, 3)[:6 * img.width].mean(0)) if thresh else None
    m = Image.new('L', (w + 2, h + 2), 0)
    if thresh:
        f = Image.new('RGB', (w + 2, h + 2), bg); f.paste(c, (1, 1))
        ImageDraw.floodfill(f, (0, 0), (255, 0, 255), thresh=thresh)
        a = np.asarray(f).astype(int); gone = (a[..., 0] == 255) & (a[..., 1] == 0) & (a[..., 2] == 255)
        gone = gone[1:-1, 1:-1]
        inner = gone[pad + 6:h - pad - 6, pad + 6:w - pad - 6]
        if inner.mean() > max_gone: gone[:] = False; gone[:pad] = True; gone[-pad:] = True; gone[:, :pad] = True; gone[:, -pad:] = True   # the flood leaked into a grey board: plain rectangle instead
    else:
        gone = np.zeros((h, w), bool)
        if pad: gone[:pad] = True; gone[-pad:] = True; gone[:, :pad] = True; gone[:, -pad:] = True
    alpha = Image.fromarray((~gone * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8 if not soft else soft))
    return bleed(c, alpha)

def bleed(rgb, alpha):
    a = np.asarray(alpha).astype(np.float32) / 255; c = np.asarray(rgb).astype(np.float32)
    out = c.copy(); known = a > 0.98
    for rad in (2, 5, 12, 30):
        pm = Image.fromarray((c * known[..., None]).astype(np.uint8)).filter(ImageFilter.GaussianBlur(rad)); am = Image.fromarray((known * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(rad))
        pmv = np.asarray(pm).astype(np.float32); amv = np.asarray(am).astype(np.float32) / 255
        fill = pmv / np.maximum(amv[..., None], 1e-3); ok = (amv > 0.02) & ~known
        out[ok] = fill[ok]; c = out.copy(); known = known | ok
    return Image.fromarray(np.dstack([out.clip(0, 255), a * 255]).astype(np.uint8), 'RGBA')

def feather(img, edge):
    """soft edge all round (painted wall adverts melt into the wall they are painted on)"""
    w, h = img.size; a = np.asarray(img).copy().astype(np.float32)
    x = np.minimum(np.arange(w), np.arange(w)[::-1]) / edge; y = np.minimum(np.arange(h), np.arange(h)[::-1]) / edge
    rng = np.random.default_rng(7); n = Image.fromarray((rng.random((h // 6 + 2, w // 6 + 2)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
    k = np.clip(np.minimum(x[None, :], y[:, None]) * 1.25 - (np.asarray(n) / 255) * 0.45, 0, 1)
    a[..., 3] *= k * k * (3 - 2 * k)
    return Image.fromarray(a.astype(np.uint8), 'RGBA')

# ------------------------------------------------------------------ the pieces, in the order the sheets hold them
H = dict(thr=14, frac=0.12, minlen=40)
names = {
    'h1': ['tongfu', 'ruichang', 'xiehe', 'yongfeng', 'dexing', 'dadong'],
    'h2': ['huamei', 'hongyun', 'baile', 'wanguo', 'jinding', 'meiya'],
    'h3': ['tianlu', 'hujiang', 'heji', 'xinguang', 'laobaocheng', 'taichang'],
    'h4': ['club', 'bank', 'customs', 'hotel', 'huaan', 'tram'],
    'h5': ['gate_dean', 'gate_fukang', 'gate_yongji', 'gate_tonghe', 'military', 'kiosk'],
}
boards, vplain, neon, posters, walls = [], [], [], [], []
for s, ns in names.items():
    im = sheet(s); rs = rects(os.path.join(HERE, f'sheet_{s}.webp'), False, **H); assert len(rs) == 6, (s, rs)
    for n, r in zip(ns, rs): boards.append((n, cut(im, r)))
im = sheet('v1'); rs = rects(os.path.join(HERE, 'sheet_v1.webp'), True, **H); assert len(rs) == 6
for n, r in zip(['v_nanbei', 'v_chouduan', 'v_zhongbiao', 'v_shenrong', 'v_yanjiu', 'v_bimo'], rs): vplain.append((n, cut(im, r)))
for s, ns in (('n1', ['n_baihuo', 'n_cafe', 'n_fandian', 'n_wuting', 'n_xiyuan', 'n_zhaoxiang']), ('n2', ['n_lifa', 'n_jiujia', 'n_lvshe', 'n_yaofang', 'n_zhongbiao', 'n_chalou'])):
    im = sheet(s); rs = rects(os.path.join(HERE, f'sheet_{s}.webp'), True, bg=np.array([0, 0, 0]), thr=22, frac=0.06, minlen=40); assert len(rs) == 6
    for n, r in zip(ns, rs): neon.append((n, im.crop((r[0] - 2, r[1] - 2, r[2] + 2, r[3] + 2))))
im = sheet('a1'); a = np.asarray(im).astype(int); bg = a[2:6, 2:6].reshape(-1, 3).mean(0); fg = np.abs(a - bg).max(2) > 14; pn = iter(['p_jinding', 'p_meiya', 'p_tianlu', 'p_baile'])
for y0, y1 in spans(fg.mean(1) > 0.12, 40):
    for x0, x1 in spans(fg[y0:y1].mean(0) > 0.12, 40): posters.append((next(pn), cut(im, (x0, y0, x1, y1), thresh=26)))
im = sheet('a2'); rs = rects(os.path.join(HERE, 'sheet_a2.webp'), False, **H); assert len(rs) == 3
for n, r in zip(['w_jinding', 'w_xiehe', 'w_dadong'], rs): walls.append((n, feather(cut(im, (r[0] + 4, r[1] + 3, r[2] - 4, r[3] - 3), pad=0, thresh=0), 26)))

table = {}
def place(atlas, key, name, img, x, y, w, h, turned=False):
    asp = img.width / img.height
    p = img.rotate(90, expand=True) if turned else img
    atlas.paste(p.resize((w, h), Image.LANCZOS), (x, y))
    W, Hh = atlas.size
    table.setdefault(key, {})[name] = [round(x / W, 5), round(1 - (y + h) / Hh, 5), round((x + w) / W, 5), round(1 - y / Hh, 5), round(asp, 4), 1 if turned else 0]

# ---- A: 3 x 12 cells of 682 x 170: thirty boards, six hanging signs lying on their side
A = Image.new('RGBA', (2048, 2048), (0, 0, 0, 0)); CW, CH = 682, 170
for i, (n, img) in enumerate(boards + vplain): place(A, 'a', n, img, (i % 3) * CW + G, (i // 3) * CH + G, CW - 2 * G, CH - 2 * G, turned=i >= len(boards))
# ---- P: posters and wall adverts
P = Image.new('RGBA', (2048, 1024), (0, 0, 0, 0)); x = G
for n, img in posters: place(P, 'p', n, img, x, G, 312, 468); x += 312 + 2 * G
place(P, 'p', walls[0][0], walls[0][1], x, G, 760, 376)
place(P, 'p', walls[1][0], walls[1][1], G, 468 + 3 * G, 760, 376); place(P, 'p', walls[2][0], walls[2][1], 760 + 3 * G, 468 + 3 * G, 760, 376)
# ---- N: neon, lit (what glows) and by day (the box and the dead tubes)
N = Image.new('RGB', (1024, 1024), (0, 0, 0)); ND = Image.new('RGB', (1024, 1024), (22, 24, 26))
def day(img):
    L = np.asarray(img).astype(np.float32) / 255; mx = L.max(2); lum = L @ np.array([0.3, 0.59, 0.11], np.float32)
    t = np.clip((mx - 0.5) / 0.38, 0, 1); t = t * t * (3 - 2 * t)                    # where a tube is
    body = np.clip(L * 0.8 + 0.035, 0, 1); grey = lum[..., None]
    body = body * 0.5 + grey * 0.5 * np.array([0.9, 0.95, 1.0], np.float32)          # the glow's colour off the metal
    sat = L / np.maximum(mx[..., None], 1e-3)                                        # the tube's hue at full strength
    tube = 0.5 * np.array([0.8, 0.8, 0.77], np.float32) + 0.36 * sat                 # milky glass with the colour of its coating
    d = body * (1 - t[..., None]) + tube * t[..., None]
    return Image.fromarray((d.clip(0, 1) * 255).astype(np.uint8))
def lit(img):
    L = np.asarray(img).astype(np.float32) / 255
    return Image.fromarray(((L ** 1.35).clip(0, 1) * 255).astype(np.uint8))
for i, (n, img) in enumerate(neon):
    x, y, w, h = (i % 6) * 170 + G, (i // 6) * 512 + G, 162, 504
    place(N, 'n', n, lit(img), x, y, w, h); ND.paste(day(img).resize((w, h), Image.LANCZOS), (x, y))

os.makedirs(OUT, exist_ok=True)
def save(img, name, q):
    img.save(os.path.join(OUT, name + '.webp'), 'WEBP', quality=q, method=6)
    img.resize((img.width // 2, img.height // 2), Image.LANCZOS).save(os.path.join(OUT, name + '_lo.webp'), 'WEBP', quality=q - 4, method=6)
save(A, 'signs_a', 84); save(P, 'signs_p', 84); save(N, 'signs_n', 86); save(ND, 'signs_nd', 84)
for f in sorted(os.listdir(OUT)):
    if f.startswith('signs_'): print(f, os.path.getsize(os.path.join(OUT, f)) // 1024, 'KB')
with open(JS, 'w') as f:
    f.write('// Where each sign sits in its atlas: [u0, v0, u1, v1, width / height of the piece itself, 1 = lying on its side].\n// Written by tools/assets/signs/build_signs.py: do not edit by hand.\n')
    f.write('export const SIGN_ATLAS = ' + json.dumps(table, separators=(',', ':')).replace('},"', '},\n  "').replace('{"a":{', '{\n "a":{\n  ').replace('],"', '],\n  "') + ';\n')
A.convert('RGB').save(os.path.join(HERE, 'preview_a.jpg'), quality=80); P.convert('RGB').save(os.path.join(HERE, 'preview_p.jpg'), quality=80); N.save(os.path.join(HERE, 'preview_n.jpg'), quality=85); ND.save(os.path.join(HERE, 'preview_nd.jpg'), quality=85)
# alpha check sheet
bgc = Image.new('RGBA', A.size, (255, 0, 255, 255)); bgc.alpha_composite(A); bgc.convert('RGB').resize((1024, 1024)).save(os.path.join(HERE, 'preview_a_alpha.jpg'), quality=80)
bgc = Image.new('RGBA', P.size, (255, 0, 255, 255)); bgc.alpha_composite(P); bgc.convert('RGB').save(os.path.join(HERE, 'preview_p_alpha.jpg'), quality=80)
