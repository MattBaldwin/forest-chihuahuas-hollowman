"""The mist's edges as it lifts (#388, the review of round 3): a ruler-straight edge.

For each frame of the change, each row's step to the next is taken as the median across the
width of the per-pixel difference in brightness: a straight edge steps every pixel of a row
alike, a ragged one only some, so its median stays small. Prints, per frame, the largest
such step and its row, with the frame's time.

    python3 row-steps.py <frames dir> [fps] [rows to skip at top and bottom]
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

frames = sorted(Path(sys.argv[1]).glob('*.png'))
fps = float(sys.argv[2]) if len(sys.argv) > 2 else 30
skip = int(sys.argv[3]) if len(sys.argv) > 3 else 2
worst = (0.0, -1, -1)
for i, f in enumerate(frames):
    a = np.asarray(Image.open(f).convert('L'), dtype=np.float32)
    d = np.median(a[1:] - a[:-1], axis=1)[skip:-skip]
    r = int(np.argmax(np.abs(d)))
    s = float(abs(d[r]))
    print(f'{i:3d} {i * 1000 / fps:6.0f} ms  step {s:5.1f}  row {r + skip}/{a.shape[0]}')
    if s > worst[0]:
        worst = (s, i, r + skip)
print('largest', worst)
