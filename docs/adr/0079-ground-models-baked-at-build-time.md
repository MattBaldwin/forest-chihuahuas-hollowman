# 0079: Ground models are baked at build time

- Status: accepted
- Issue: #352 (follows ADR 0077, #341)

## Context

ADR 0077 made items on the ground light: each item model is built at `GROUND_DETAIL` and made
into one ground model. It was still built **in code, on the main thread, the first time a drop of
it came into view**: one block of work per model, a frame apart. At 4× CPU throttle (a stand-in
for a phone) that block was **346 to 883 ms** for 14 of the 16 items. A phone stalls when it finds
loot.

## Decision

1. **The same recipe, at build time.** `pnpm --filter @fch/client ground-models:bake`
   (`scripts/ground-models/bake.ts`) serves the dev-only page `/ground-models`
   (`src/items/ground/bake-page.ts`) in headless Chromium, as the icon render does (ADR 0047).
   For each entry in `ITEM_MODELS` it builds the model at `GROUND_DETAIL`, reduces its scans and
   runs `groundModel()` (now in `scenes/gathering/ground-model.ts`; the game never runs it). It
   takes whatever an `ItemModel` builds, so new item kinds (#348) bake with no change here.
2. **One `.glb` per item** at `public/assets/items/models/ground/<name>.glb` (asset ref
   `models/ground/<name>`, in the lazy `items` bundle), written by gltf-transform: welded,
   Meshopt-compressed and quantised. The colour stays in `COLOR_0` (VEC3).
3. **Materials as data, not copies.** Each part's node holds its material in `extras`
   (`GroundPartExtras`, `src/items/ground/baked.ts`). A texture is named, not copied:
   - a shared item surface map, by its asset ref;
   - a scan's own texture, by the scan's ref and texture index;
   - a texture painted in code (cloth's plaid, the battery's wrapper, the acorn's cap), baked
     into the `.glb` as KTX2 (ETC1S, at most 512²).

   UVs are stored in [0, 1] so they quantise. The real UV is `min + size × stored`, and the game
   folds that into each texture's offset and repeat (`onStoredUvs`; exact for unrotated
   textures, and the bake refuses a rotated one).

4. **The game loads, it doesn't build.** `createWorldItemModels` takes the `.glb` through the
   asset manager when a drop first comes into view. It puts each part's `MeshStandardMaterial`
   back together from the extras: the sack's one shader program, and the same blank 1×1 maps for
   a part without a map. It releases every reference on dispose. The frame queue from ADR 0077
   is gone. A file that fails to load, or was baked in another format (`GROUND_BAKE_VERSION`),
   leaves the sack in place.
5. **Kept current by a test.** `src/items/ground/ground-models.json` records, per model, a
   hash of everything it was baked from (`scripts/ground-models/inputs.ts`), plus its triangles
   and bytes. The hash covers the model file, the kit, the model contract, the ground recipe,
   the bake code and the bytes of every asset the model uses. `tests/ground-models.test.ts`
   fails on a stale or missing bake. It also applies ADR 0077's limit of 16,000 triangles to
   each baked file, read from its glTF JSON. That test replaces `ground-model-budget.test.ts`,
   which built every model in Node.

## Results

Measured with `pnpm --filter @fch/client find-hitch`: an iPhone 13 context, CPU throttled 4×,
the game paused behind the inventory (so it draws nothing until a model is ready, #354), each
item's ground model loaded from scratch. Times are the longest main-thread task, read from
Chrome's trace.

| Item               | Before (`main`, built) | After (baked, loaded) |
| ------------------ | ---------------------- | --------------------- |
| splitting maul     | 883 ms                 | 9.7 ms                |
| camp jacket        | 516 ms                 | 7.6 ms                |
| flashlight battery | 494 ms                 | 4.1 ms                |
| hiking boots       | 353 ms                 | 5.1 ms                |
| all 16             | 34 to 883 ms           | 3.9 to 9.7 ms         |

- **Before:** the build runs inside an animation frame, so frames count.
- **After:** the load runs in fetch and promise callbacks. The frames the ready model asks for
  (`requestRedraw`) only draw, and they are reported apart. On the software renderer every frame
  is hundreds of milliseconds whatever it holds.
- **Not counted:** the upload to the GPU at a model's first draw.
- **Garbage collection:** each run of 16 back-to-back loads had one or two major GCs of the
  page's whole heap (34 to 69 ms at 4×), each landing during whichever load was running. They
  are the only main-thread tasks over 16 ms. `find-hitch` names them.

**Download:** 662 KB for all 16 files (394 KB gzipped), 11 to 146 KB each. A file loads only
when its item first lies in view. The shared surface maps and scans they name are already in
the `items` bundle. The test holds the total to 50 KB per model on average (800 KB for the
first 16), so each new item brings its own share: with the five higher-tier items of #485 it is
911 KB for 21.

**Looks:** the finds look the same on a phone, by day and by night
(`docs/screenshots/loot-finds-352/`). The icons are unchanged: the atlas and its hashes are not
touched.

Side by side at close range, each baked file and the same model built at runtime differ by 0.1
to 1.0 levels out of 255 on average (`close-up-built-vs-baked-*.jpg`). One difference is
deliberate. The boot's lining computed a NaN colour where `pow()` took a value a rounding error
below zero, and the NaN drew the whole lining black. The ground recipe now counts a NaN colour
as 0, and the bake refuses any non-finite number. The boot model itself is unchanged, so its
icon is too.

## Consequences

- **After changing an item model, the kit or a scan,** run `ground-models:bake` and then
  `assets:manifest`. The stale test names the command.
- **A new item model** gets a ground file from the same command, plus a row in `ASSETS.md`
  (`check-assets` fails without one).
- **The bake needs Chromium:** models are built in a page, as the icons are. It does not run in
  CI. CI only checks that the bake is current.
