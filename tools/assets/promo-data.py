# Builds the three lobby pictures of one battlefield (client/assets/promo/) from a 16:9 picture (a still taken in the game).
#   python3 promo-data.py <id> <keyart.png> <outdir> <depth_anything_v2_vits.onnx> [horizon]
#     <id>      battlefield id (village, bund ...): the files are <id>.jpg (2560x1440), <id>_t.jpg (480x270), <id>_d.png (960x540 data map)
#     horizon   only for a battlefield with water: the waterline in the picture (heights: 0 = top, 1 = bottom), either one
#               number, or points x:y,x:y,… from left to right for a shore that slants (Bund: 0:0.57,0.2:0.578,0.65:0.765,1:0.875)
# The data map: R = nearness (1 near, from Depth Anything V2 small), G = water mask, B = lit windows / lamps / fire.
# Needs: pip install numpy pillow onnxruntime ; the model: github.com/fabio-sim/Depth-Anything-ONNX releases (depth_anything_v2_vits.onnx).
# After replacing a picture, raise the ?v= number in client/js/ui/backdrop.js.
import sys, os, numpy as np, onnxruntime as ort
from PIL import Image, ImageFilter
name, src, outdir, model = sys.argv[1:5]; water = len(sys.argv) > 5; hor = [[float(n) for n in v.split(':')] for v in sys.argv[5].split(',')] if water else [[0]]
if len(hor[0]) == 1: hor = [[0, hor[0][0]], [1, hor[0][0]]]
out = os.path.join(outdir, name + '_d.png')
im = Image.open(src).convert('RGB'); W, H = 960, 540
x = np.asarray(im.resize((518, 518), Image.BICUBIC), np.float32) / 255
x = ((x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]).transpose(2, 0, 1)[None].astype(np.float32)
s = ort.InferenceSession(model)
d = s.run(None, {s.get_inputs()[0].name: x})[0][0]
d = (d - d.min()) / (d.max() - d.min() + 1e-6)
D = np.asarray(Image.fromarray((d * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
a = np.asarray(im.resize((W, H), Image.LANCZOS), np.float32) / 255
lum = a @ [0.299, 0.587, 0.114]
# emissive: bright and warm (lit windows, lamps, fire glow)
warm = np.clip((a[..., 0] - a[..., 2]) * 3.0, 0, 1)
E = np.clip((lum - 0.52) / 0.3, 0, 1) * np.clip(warm * 1.6, 0, 1)
E *= np.clip((D - 0.03) / 0.05, 0, 1)                                         # not the glow in the sky
E = np.asarray(Image.fromarray((E * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)), np.float32) / 255
G = np.zeros((H, W), np.float32)
if water:
    # the water is a plane running away from the camera: on every row it is the farthest thing; what stands on it is nearer
    for y in range(H):
        row = D[y]; base = np.percentile(row, 6)
        G[y] = np.clip(1.6 - (row - base) / 0.05, 0, 1)
    yy = np.linspace(0, 1, H)[:, None]; line = np.interp(np.linspace(0, 1, W), [p[0] for p in hor], [p[1] for p in hor])[None, :]
    G *= np.clip((yy - line) / 0.02, 0, 1)                      # only below the horizon line given
    G = np.asarray(Image.fromarray((G * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(7)).filter(ImageFilter.GaussianBlur(2.5)), np.float32) / 255
o = np.stack([D, G, E], -1)
Image.fromarray((np.clip(o, 0, 1) * 255).astype(np.uint8)).save(out, optimize=True)
big = im.resize((2560, 1440), Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=1.6, percent=55, threshold=2))
big.save(os.path.join(outdir, name + '.jpg'), quality=88, optimize=True, progressive=True, subsampling=0)
im.resize((480, 270), Image.LANCZOS).save(os.path.join(outdir, name + '_t.jpg'), quality=84, optimize=True)
print('ok', name)
