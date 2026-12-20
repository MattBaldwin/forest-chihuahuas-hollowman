# ADR 0047: Rendered 3D item icons

- Status: accepted
- Issue: #194
- Supersedes: the presentation part of ADR 0042 (line icons stay as content and as the fallback)

## Context

The owner reviewed the monoline item icons (ADR 0042) and said they "read as generic iPhone
icons and not a custom game". They chose rendered 3D item icons in a grounded, realistic tone,
which the owner plays on an iPhone in portrait. Constraints: one data-driven model per item; no
runtime 3D in the inventory; sharp at DPR 3; the existing rarity frames stay; small on a phone;
Poly Haven CC0 photoscans preferred; additive content changes.

## Decision

1. **One model per item, keyed by the item's existing `asset` ref.** Every item already names
   `models/items/<name>` in content, so content does not change. A model is a file in
   `apps/client/src/items/models/<name>.ts` that default-exports `defineItemModel({ asset, uses,
build, icon })`. `items/registry.ts` finds them with `import.meta.glob`; adding an item's model
   is adding a file. `uses` lists every asset ref the model loads, and the kit refuses any other.
2. **Photoscans where Poly Haven has the object, code where it does not.** Rock, stone, stick,
   work gloves and hiking boots start from Poly Haven CC0 glTF scans (`pnpm assets:item-sources`
   cuts out the node, centers and scales it). Some are reshaped in code: the boot's shaft,
   opening, tongue and laces; the gloves' shorter fingers. The other eleven are built in code
   from a small geometry kit (`items/kit/`: swept tubes, prisms, noise displacement, Laplacian
   relax, painted canvas textures). They are the bone, jacket, cloth, fiber, battery, acorn,
   marshmallow, torch, firewood, splitting maul and scrap metal. They are dressed in six scan
   surfaces: leather, split wood, bark, rust, canvas and bone. A scan whose silhouette is the
   wrong object stays out, even if it is close: an axe is not a maul, and a labelled can is
   not scrap steel.
   They live in a new lazy `items` asset bundle, about 4.6 MB, which is never loaded before
   first play.
3. **One studio, rendered at build time.** `pnpm --filter @fch/client item-icons:render` serves
   the client with Vite, opens headless Chromium on the dev-only `/item-icons` page and renders
   each model with the same rig. The rig is a fixed fov-24 camera with per-model yaw, pitch, roll
   and zoom; automatic framing to 80% of the frame; a dim warm key (about 3500 K) with a shadow;
   a cool moonlight rim; a faint hemisphere fill; a dark dome for reflections; AgX tone mapping.
   Framing fits the model's projected vertices (not a bounding sphere, which would leave long
   thin items small) to 90% of the frame, so every item fills the same share of its cell.
   Each render is made at 1024² and halved down to 512² (contact sheet) and 256² (atlas cell).
   It is composited on a dark vignette that fades to transparent inside the cell, so it sits in
   any rarity frame.
4. **A 2048×512 WebP atlas (about 240 KB) plus a JSON index**, committed in
   `apps/client/src/items/icons/`. Cells are 256 px. A labelled pack cell keeps a band of about a quarter of its height for the item's
   name and fits the icon in the area above it (74% of the cell's height), so the item never sits
   under the label's glyphs. An unlabelled cell draws its icon at 86% of its width. 256 px covers a phone's cells at DPR 3. The inventory's `ItemIcon` draws its cell as a CSS
   background in percentages, so CSS sizes the icon to its cell. It falls back to the item's
   line icon when the atlas lacks the item. The atlas is preloaded with single-player warm-up.
5. **Staleness is a test failure.** The JSON stores, per icon, a hash of every input: the model
   file, the shared kit and studio code, and the bytes of each asset in `uses`.
   `apps/client/tests/item-icons.test.ts` recomputes it, so a change that is not re-rendered
   fails CI. It also checks that every item has a model, every model an item, and each icon a
   unique cell. A content test checks that each item has its own model ref.

## Consequences

- An icon change is: edit the model, run the render, commit the atlas. Rendering all 16 takes
  about 10 s with SwiftShader, so CI needs no GPU.
- The same models can later be the world drops and the held items. Wiring them into
  `world-items-view` and the character hands is a follow-up; those files are owned by other
  lanes.
- Line icons (ADR 0042) remain required in content, as the fallback and for tests of uniqueness.
- The atlas grows by one 256² cell per item; 32 items fit in 2048×1024.
