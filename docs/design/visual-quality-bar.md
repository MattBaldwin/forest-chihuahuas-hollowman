# Visual quality bar

**Owner decision (Matt, 2026-12-20):** every rendering must look **modern, not pixelated or "crusty old graphics"**. Nothing visual goes in front of the owner until it passes this bar. The art direction (`docs/design/art-direction.html`) says _what_ things look like; this page says _how well_ they must be rendered.

"Stylized dark 3D" (bible Non-Negotiable 1) means a modern stylized horror look: considered shapes, real material detail, clean edges and good lighting. It does not mean low-poly, flat-coloured or aliased.

## The bar

Every change that adds or alters anything visible (models, materials, lighting, post-processing, UI, VFX) must meet all of these at the **Medium** preset and above:

1. **Clean edges.** No stair-stepped or shimmering edges at 1080p. Antialiasing must actually be active in the final image. MSAA on the renderer has no effect behind the post-processing composer, so use composer multisampling and/or SMAA.
2. **Native resolution.** Render at the display's pixel ratio (clamped per preset), not a reduced internal resolution on HiDPI screens. Drop below native only through dynamic resolution, when frame time misses the budget.
3. **Real materials on hero surfaces.** Characters, chihuahuas, enemies, the Hollowman, near vegetation, the ground and camp structures use PBR materials (albedo + normal + roughness, plus metalness or AO where it helps). No flat, single-colour, untextured surfaces on anything the camera sees up close.
4. **Smooth organic forms.** No visible faceting on heads, bodies, limbs, trunks or creature silhouettes at their normal viewing distance. Hair, foliage, twigs and fur use alpha-tested or alpha-to-coverage cards (or an equivalent), never solid blocks.
5. **Sharp textures.** Mipmapped textures with anisotropic filtering, and enough texel density that close-ups don't blur or pixelate. Textures are compressed (e.g. KTX2/Basis) to stay within the asset and load budgets.
6. **Clean lighting and post.** Soft shadow filtering with no acne, peter-panning or crawling. No colour banding (keep half-float targets). Film grain is subtle and resolution-aware: it must not read as noise or pixelation at 100%.
7. **Characters hold up at the closest gameplay distance on a phone.** Every change that faces a character (bodies, heads, faces, hair, clothing, held items, poses, character lighting, the camera rig) is reviewed **in the real game** at the closest camera distance gameplay reaches (the boom pulled in by a tree or wall behind the player), on a phone held **upright (portrait)**, at night. Owner feedback on #211: Matt plays only on iPhone in portrait, and a close-up that passed in a look-dev scene looked shoddy there. The bar there is "professional and polished, not AAA". Faces read (eyes, brow, nose, lips), hands hold what they hold, garments separate from the skin and from each other, and nothing reads as flat black or plastic.
8. **Every visible change holds up in portrait and landscape, by day and by night.** Owner feedback, 2026-12-24 (#254, #255): the owner plays on an iPhone, often held upright, and in daylight a portrait view showed what landscape and night captures had hidden: a camera aimed at the sky, clip-art trees, a flat grey ground and a striped hair helmet. Environment, lighting, camera and HUD changes are reviewed in the real game at the default follow camera in **both** orientations, in **daylight and at night**. In daylight, nothing gets darkness or fog to hide behind.
9. **Within budget.** All of the above holds while meeting bible Non-Negotiables 9–11 (60 fps at 1080p on Medium on M1 / Iris Xe class, 30 fps on Low under heavy load, under 20 MB before first playable). Low may give up 1–6 where it must, but must still use at least FXAA/SMAA.

## Review material

Every PR with a visual change attaches captures that show the bar is met:

- Captured with Playwright at `deviceScaleFactor: 2` and a viewport of at least 1600×900, with antialiasing on.
- **Never crop a small region and scale it up.** Use a closer camera instead.
- Clips at 1080p or above.
- For changes to rendering quality, a before/after pair of the same view at 100% crop.
- For every visible change (rule 8): iPhone 13 portrait (390×844) **and** landscape (844×390) captures at 3× from the preview build with `tests/e2e/support/ios-webgl.ts` and touch emulation (`hasTouch`, `isMobile`, so the real touch HUD shows), at the default follow camera, in daylight and at night.
- For character-facing changes (rule 7): captures from the preview build in iPhone 13/15 portrait emulation (390×844 at 3×, with `tests/e2e/support/ios-webgl.ts`), at night, by the campfire and in the forest, at the normal and the closest camera distance, plus an iPhone landscape and a desktop capture. `pnpm --filter @fch/client closeup:shots` takes them from a review build; `closeup:lookdev` takes 3-angle close-ups of the hands and head.

## Gate

The supervisor reviews every capture against this page before anything is shown to the owner, and sends back anything that fails with the specific items it misses. An issue with a visual change is not done until its captures pass.

The review follows `docs/design/review-checklist.md`, item by item. It runs on the fixed owner-view shot list (`pnpm --filter @fch/client owner-view:shots`), not only the angles the author chose, and an independent second reviewer checks the same frames. The same review runs before every preview build goes to the owner. Every problem the owner finds that review missed goes into `docs/design/owner-feedback-log.md` with a new guard, so each round catches more than the last.
