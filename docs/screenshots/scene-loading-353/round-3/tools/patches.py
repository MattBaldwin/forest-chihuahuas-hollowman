"""
The loading pictures' cut-outs (#388 round 3), made from the graded pictures themselves:

- `<way>-window-empty.webp`: the lit window with its figure taken out (each row of the figure
  filled from the glass either side of it, the glazing bar drawn on again).
- `<way>-window-figure.webp`: the figure alone, with alpha, over that empty window as it stands.
  The two together are the window as it is; the figure layer moves for the one rare event.
- `<way>-window-unlit.webp`: the window gone out, its glass and halo brought down to the wall.
- `<way>-sky.webp`: where the sky is (alpha), at an eighteenth of the size, soft: the clouds drift there
  alone, never across a crown or the tower.

  python3 patches.py <scene-loading dir> portrait|landscape <window x> <window y>

The window's place (fractions of the picture, as `life.ts`'s light) is searched round for the
glass. It prints the rectangles (fractions of the picture) for `life.ts`.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

src, way, wx, wy = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
pic = Image.open(f'{src}/forest-{way}.webp').convert('RGB')
W, H = pic.size
a = np.asarray(pic).astype(np.float32)
lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)

# The glass: the bright pixels round the window's place, as one box.
cx, cy, R = int(wx * W), int(wy * H), 45
box = lum[cy - R:cy + R, cx - R:cx + R]
ys, xs = np.nonzero(box > 150)
g0x, g1x = cx - R + xs.min(), cx - R + xs.max() + 1
g0y, g1y = cy - R + ys.min(), cy - R + ys.max() + 1
glass = a[g0y:g1y, g0x:g1x].copy()
gl = lum[g0y:g1y, g0x:g1x]
bright = np.median(gl[gl > 150])
dark = gl < bright * 0.62
h, w = gl.shape

# The figure: dark columns in the upper half of the glass (its head and shoulders), widened.
# Below the glass's top frame (its first rows), down to the chest.
upper = dark[int(h * 0.14): int(h * 0.62)].copy()
upper[upper.mean(1) > 0.6] = False  # a bar across the glass
cols = np.nonzero(upper.sum(0) > 2)[0]
# Sideways the window is tilted and its frame crosses the glass: the columns are given (argv).
if len(sys.argv) > 6:
    cols = np.array([int(sys.argv[5]), int(sys.argv[6]) - 3])
if os.environ.get('SHOW'):
    for y in range(h):
        print(''.join('#' if v else '.' for v in dark[y]))
f0, f1 = max(0, cols.min() - 2), min(w, cols.max() + 3)

# Fill each row's dark run where it lies within the figure's columns, from the glass either side
# of it. A run that reaches past them is a glazing bar or the sill, and is left as it is.
mid = (f0 + f1) // 2
empty = glass.copy()
for y in range(h):
    row = dark[y]
    if not row[mid - 2: mid + 3].any():
        continue
    x = mid if row[mid] else mid - 2 + int(np.argmax(row[mid - 2: mid + 3]))
    left = x
    while left >= 0 and row[left]:
        left -= 1
    right = x
    while right < w and row[right]:
        right += 1
    if y >= h * 0.75 and f0 >= 2 and f1 + 1 < w:
        # The bottom of the glass: the bar and the sill, carried across where the figure stood
        # (its legs behind them would otherwise stay when it steps aside).
        left, right = f0 - 2, f1 + 1
    elif left < f0 - 1 or right > f1 or left < 0 or right >= w:
        continue
    # Past the figure's soft edge, from two clear pixels each side.
    left, right = max(left - 2, 1), min(right + 2, w - 2)
    a_, b_ = glass[y, left - 1: left + 1].mean(0), glass[y, right: right + 2].mean(0)
    for x in range(left, right + 1):
        t = (x - left + 1) / (right - left + 2)
        empty[y, x] = a_ * (1 - t) + b_ * t

# Row by row the fill leaves faint streaks where the figure's soft edge met each row: smooth the
# filled glass up and down (not into the bar and sill at the bottom).
fill = np.abs(empty - glass).sum(2) > 1
top = int(h * 0.72)
for _ in range(3):
    sm = empty.copy()
    sm[1:top - 1] = (empty[:top - 2] + 2 * empty[1:top - 1] + empty[2:top]) / 4
    empty = np.where(fill[..., None], sm, empty)

# The figure's alpha: how far each pixel is from the empty glass toward the figure's colour.
el = empty @ np.array([0.2126, 0.7152, 0.0722], np.float32)
fig_l = np.percentile(gl[dark[:, f0:f1].any(1)][:, f0:f1] if False else gl[:, f0:f1][dark[:, f0:f1]], 10)
alpha = np.clip((el - gl) / np.maximum(el - fig_l, 1), 0, 1)
alpha[:, :f0] = 0
alpha[:, f1:] = 0
fig_rgb = np.median(glass[:, f0:f1][dark[:, f0:f1]], axis=0)
figure = np.dstack([np.broadcast_to(fig_rgb, (h, w, 3)), alpha[..., None] * 255]).astype(np.uint8)

def save(arr, name, mode):
    Image.fromarray(arr.astype(np.uint8), mode).save(f'{src}/{way}-{name}.webp', lossless=True)

save(np.clip(empty, 0, 255), 'window-empty', 'RGB')
save(figure, 'window-figure', 'RGBA')

# Gone out: the glass and its halo down to the wall round the window.
P = 10
u0x, u1x, u0y, u1y = g0x - P, g1x + P, g0y - P, g1y + P
crop = a[u0y:u1y, u0x:u1x]
ring = np.concatenate([crop[:3].reshape(-1, 3), crop[-3:].reshape(-1, 3), crop[:, :3].reshape(-1, 3), crop[:, -3:].reshape(-1, 3)])
wall = np.median(ring, axis=0)
cl = crop @ np.array([0.2126, 0.7152, 0.0722], np.float32)
wl = float(wall @ np.array([0.2126, 0.7152, 0.0722]))
out = crop.copy()
over = cl > wl
out[over] = wall
inside = np.zeros(cl.shape, bool)
inside[P:-P, P:-P] = True
out[inside] = wall * 0.72  # the dark room behind the glass
# Its alpha: whole where it changes anything, soft at the patch's edge.
yy, xx = np.mgrid[0:out.shape[0], 0:out.shape[1]]
edge = np.minimum.reduce([yy, xx, out.shape[0] - 1 - yy, out.shape[1] - 1 - xx]).astype(np.float32)
al = np.clip(edge / 4, 0, 1) * 255
save(np.dstack([out, al]), 'window-unlit', 'RGBA')

# The sky: bluish, lighter than the trees round it, and open (not a crown's gap), soft.
r, g, b = a[..., 0], a[..., 1], a[..., 2]
sky = (lum > 28) & (b >= r) & (b > g * 0.95)
# Never over the tower: its cabin is bluish grey, and its legs too thin to keep at this size.
for x0, y0, x1, y1 in {'portrait': [(0.35, 0.24, 0.57, 0.42)], 'landscape': [(0.32, 0.04, 0.47, 0.72)]}[way]:
    sky[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)] = False
m = Image.fromarray((sky * 255).astype(np.uint8)).resize((W // 18, H // 18), Image.BOX)
m = m.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
sky_a = np.asarray(m).astype(np.float32)
# Only the upper part: below the tree line, nothing.
limit = int(sky_a.shape[0] * (0.42 if way == 'portrait' else 0.5))
sky_a[limit:] = 0
Image.fromarray(np.dstack([np.zeros(sky_a.shape + (3,), np.uint8) + 255, sky_a.astype(np.uint8)]), 'RGBA').save(f'{src}/{way}-sky.webp', lossless=True)

f = lambda v, n: round(v / n, 5)
print(json.dumps({
    'glass': [f(g0x, W), f(g0y, H), f(g1x - g0x, W), f(g1y - g0y, H)],
    'unlit': [f(u0x, W), f(u0y, H), f(u1x - u0x, W), f(u1y - u0y, H)],
    'figure': [f(f0, g1x - g0x), f(f1, g1x - g0x)],
}))
