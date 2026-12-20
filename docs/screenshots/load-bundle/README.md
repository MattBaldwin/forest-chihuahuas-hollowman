# Load time and bundle (#161): lantern texture budget

The lantern's four maps went from 1024² to 512² (the prop budget in `pnpm assets:check`). These
captures check that the change cannot be seen where the lantern is largest on screen, in front of
the player at spawn.

- 1600×900 at device scale factor 2 (3200×1800), Medium, headless Chromium on SwiftShader, 5 s
  after the first frame.
- `before` and `after` use the same build of this branch. The only difference is the lantern GLB:
  `before` is the 1024² one from `main`, and `after` is the 512² one.
- `game-medium-*.jpg`: the whole frame (JPEG, quality 92).
- `lantern-*.png`: the lantern post cropped at native resolution (pixels 1080–1600 × 520–1320),
  not scaled, saved as lossless PNG.

The mean per-pixel difference inside the lantern crop is 1.5/255. Across the whole frame it is
1.4/255, which comes from animated characters and noise. No difference is visible.
