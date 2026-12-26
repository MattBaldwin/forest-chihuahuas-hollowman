# Asset sources

Unoptimized source assets. The optimizer (`pnpm assets:optimize`) turns them into the compressed
files the client loads from `apps/client/public/assets/`. Only the optimized output is committed.

- `sources.json` lists third-party sources by URL and SHA-256. `pnpm assets:fetch` downloads any
  that are missing and verifies the hash. Downloaded files are git-ignored.
- Layout: `assets-src/<bundle>/<kind>/<name>.<ext>` becomes
  `apps/client/public/assets/<bundle>/<kind>/<name>.<ext'>` and the asset ref `<kind>/<name>`
  (for example `core/models/lantern.glb` → ref `models/lantern` in bundle `core`).
- Bundles stream (#31, `docs/adr/0037-zone-streaming.md`): `core` loads before the first playable
  moment and stays resident; `zone-<ring>` (for example `assets-src/zone-2/...`) holds what only
  that zone ring needs, is fetched as the camera nears the ring and is released when it is far
  away. Only `zone-1` (the camp's ring) is needed before the first playable moment. Put anything
  that can appear anywhere (players, creatures, items) in `core`.
- `items` (#194, ADR 0047) holds the item models and the scan surfaces they use, and each item's
  ground model (`models/ground/`, #352, ADR 0079). The game loads it lazily, a find at a time.
  `pnpm assets:item-sources` writes its sources (`assets-src/items/...`) from the Poly Haven
  scans listed in `sources.json`: it keeps the named node of each scan, centers and scales it,
  and resamples every surface map to a 1024² square. Then run
  `pnpm assets:optimize --only items/`, `pnpm --filter @fch/client assets:manifest`,
  `pnpm --filter @fch/client item-icons:render` and
  `pnpm --filter @fch/client ground-models:bake` (then `assets:manifest` again). A changed item
  model, kit or scan fails `tests/ground-models.test.ts` until it is baked again.
- Camp props (#38: the stash's crate) are whole Poly Haven scans: `pnpm assets:prop-sources`
  scales each to its real size, stands it on the origin and writes
  `assets-src/<bundle>/models/<name>.glb`. Then run `pnpm assets:optimize --only <name>` and
  `pnpm --filter @fch/client assets:manifest`.
- Every file under `apps/client/public/assets/` must be listed in [`ASSETS.md`](../ASSETS.md)
  with its source, author, license and URL. `pnpm assets:check` (run in CI) enforces this.
- Sources that are only inputs to a build step live under `assets-src/.sources/` (folders
  starting with `.` are never optimized or shipped). `pnpm assets:compose-players` builds the
  player bodies (`core/models/player-male.glb`, `player-female.glb`) from the Quaternius sources
  there: hair and facial hair are shared by both bodies (see `docs/adr/0013-body-frames.md`).
  It also smooths the meshes, re-sculpts the heads (with eyeballs and brow cards) and builds the
  strand hair (see `docs/adr/0019-character-fidelity.md`).
  Its last step warps each body to adult proportions; `pnpm assets:proportion-players` runs that
  step alone after a change to `body-shapes.ts` (see `docs/adr/0059-adult-body-proportions.md`).
  `pnpm assets:character-textures` packs the Poly Haven cloth scans under `.sources/polyhaven/`
  and generates the procedural skin, hair and fold maps into `core/textures/*-detail.png`, and
  the eye colour map `core/textures/eye.png`. Run both before `pnpm assets:optimize`, which
  encodes `*-detail.png` as linear UASTC KTX2 (other textures, such as the eye, as sRGB ETC1S).
