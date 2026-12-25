# Visual quality bar

**Owner decision (Matt, 2026-12-20):** every rendering must look **modern, not pixelated or "crusty old graphics"**. Nothing visual goes in front of the owner until it passes this bar. The art direction (`docs/design/art-direction.html`) says _what_ things look like; this page says _how well_ they must be rendered.

"Stylized dark 3D" (bible Non-Negotiable 1) means a modern stylized horror look: considered shapes, real material detail, clean edges and good lighting. It does not mean low-poly, flat-coloured or aliased.

## First: is it worth looking at?

**Owner decision (Matt, 2026-12-25):** "Let's raise the bar... We need to raise it significantly." A build that review had scored 7 out of 10 didn't meet even the old bar on the owner's phone. The rules below catch faults. A frame can pass all of them and still be dull, so these come first:

1. **Every view has a picture in it.** A foreground, a middle ground and something in the distance worth walking towards. No empty lawn in front of a wall of trees.
2. **Colour and light are planned.** A clear light direction, warm against cool, and the player always separate from the background. No muddy darks, no unexplained glow.
3. **Shapes are designed.** Stylized dark 3D (bible Non-Negotiable 1): clean, deliberate silhouettes. No noise standing in for detail.
4. **Nature grows in groups.** Plants cluster, overlap and thin out at paths and trunks. Nothing looks scattered evenly or pasted on.
5. **Characters have appeal.** Alive when standing still, from the side and the back too, with a readable face, shaped hair, layered clothes and proper footwear.

### Scoring

Scores are anchored to other games, never to our last build:

| Score | Means                                         |
| ----- | --------------------------------------------- |
| 5     | A hobby project or an engine demo             |
| 7     | Fits in a well-reviewed indie game on a phone |
| 8     | Could be a store screenshot for that game     |
| 9     | People would share it                         |

- **To pass:** no frame under 7, and the median at 8 or above. A frame someone has to make excuses for is under 7.
- **Random frames count.** On top of the fixed shot list, each round has at least 12 frames at random places, angles and times of day, half of them portrait, including the player standing still from the side. No re-rolling a bad one.
- **Compared blind.** The independent reviewer gets our frames mixed with frames of at least three shipped stylized games, unlabelled, and ranks them all. Ours must not all sit at the bottom. Reference frames stay out of the repository (they aren't ours).
- **Improving on the last build isn't a pass.**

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
