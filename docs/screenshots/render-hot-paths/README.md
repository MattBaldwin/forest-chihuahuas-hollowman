# Render hot paths (#157): anti-aliasing captures

1600×900 at device scale factor 2 (3200×1800, native for Medium and up), whole frames, nothing
cropped or scaled. `before` is `main` at caa5c83; `after` is this branch.

- `menu-*`, `builder-*` at `medium` and `high`.
- Before: Medium had no anti-aliasing in these scenes (no canvas MSAA, no post stack); High used
  canvas MSAA. After: every preset draws them through `AntialiasedPath` (the preset's MSAA, or
  SMAA on Low) with the canvas MSAA off, and the colours are unchanged (no tone mapping added).
