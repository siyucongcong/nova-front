# find the sign rectangles on a sheet (flat grey or black background)
import sys, numpy as np
from PIL import Image
def spans(mask, minlen):
    out, s = [], None
    for i, v in enumerate(list(mask) + [False]):
        if v and s is None: s = i
        if not v and s is not None:
            if i - s >= minlen: out.append((s, i))
            s = None
    return out
def rects(path, vertical=False, bg=None, thr=30, frac=0.5, minlen=60):
    im = np.asarray(Image.open(path).convert('RGB')).astype(int)
    if bg is None: bg = im[2:6, 2:6].reshape(-1, 3).mean(0)
    fg = (np.abs(im - bg).max(2) > thr)
    H, W = fg.shape; out = []
    if vertical:
        for x0, x1 in spans(fg.mean(0) > frac, minlen):
            ys = spans(fg[:, x0:x1].mean(1) > frac, minlen)
            if ys: out.append((x0, ys[0][0], x1, ys[-1][1]))
    else:
        for y0, y1 in spans(fg.mean(1) > frac, minlen):
            xs = spans(fg[y0:y1].mean(0) > frac, minlen)
            if xs: out.append((xs[0][0], y0, xs[-1][1], y1))
    return out
if __name__ == '__main__':
    for p in sys.argv[2:]:
        r = rects(p, sys.argv[1] == 'v'); print(p, len(r), r)
