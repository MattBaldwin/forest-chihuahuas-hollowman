# ADR 0013: Male and female body frames with shared hair

- Status: accepted
- Issue: #136

## Context

Owner feedback on the prototype demo: character creation needs male and female bodies, and
every hairstyle (and every other appearance option) must be available on either body. Until now
every player rendered on one Quaternius placeholder body whose hair was part of its head mesh,
so the hairstyle choice was not visible at all.

## Decision

1. **`Appearance.bodyFrame`** (`MASCULINE` | `FEMININE`, `BODY_FRAMES` in `@fch/protocol`), an
   additive field. The content schema labels it "Male" / "Female" and marks it
   `control: 'toggle'`, so the builder shows it as a toggle at the top of the panel.
   `sanitizeAppearance` gives a missing or invalid frame the default, `MASCULINE`: every look
   saved before this change rendered on the male mesh, so old saves keep looking the same. The
   client's saved settings take the frame from `DEFAULT_APPEARANCE`, not from the default
   preset (which is feminine). The frame travels in the snapshot with the rest of the
   appearance.
2. **Two bodies, one skeleton, one animation set.** `player-male.glb` (Quaternius Modular Men,
   Casual2) and `player-female.glb` (Quaternius Modular Women, Casual) have the same bone
   hierarchy and names: the women's finger bones (numbered from 1) are renamed to the men's
   numbering (from 2) at build time. Both retarget the same `player-animations` clips, so
   locomotion and everything layered on it work unchanged. Both rigs share one `RigAppearance`
   map: the build gives both bodies the same material names (`Skin`, `Top`, `Bottom`, `Shoes`,
   `Hair`, `FacialHair`, …).
3. **Hair is orthogonal to the frame.** The asset build (`pnpm assets:compose-players`, in
   `tools/optimize-assets`) cuts hair and facial hair out of other CC0 Quaternius heads, turns
   each into a rigid mesh in the space of its head bone, and normalizes it to a unit head box.
   Each body gets a `HeadMount` node under its `Head` bone that maps the unit box onto that
   body's head; the same hair meshes (`Hair_<STYLE>`, `FacialHair_<STYLE>`) go under it on both
   bodies. The per-frame fit is one transform per body (the women's heads are modelled open
   under the hair, so the female body also gets the men's bald cranium as a skin `Scalp`). Long
   hair also carries a hair-coloured cap (the men's cranium, lifted) under its strands, so no
   skin shows between them from any angle. Stubble is a half-transparent `Stubble` layer lifted
   off each body's own jaw (it has to hug that face); it is the one piece built per body, and
   it is still one style available on both. There is one hair list, never a per-frame one, and
   no option is filtered by frame.
4. **`PlayerView`** in the client wraps a `CharacterView` and rebuilds it on the body for the
   current frame when the frame changes. Scenes load both bodies (`loadPlayerRigs`).
5. **Gore is unaffected.** The gore policy is looked up by age band only (ADR 0009); nothing in
   rendering or rules reads the body frame.

## Consequences

- Adding a hairstyle: add it to `HAIR_STYLES`, add a piece to `PIECES` in `compose-players.ts`,
  rebuild the assets, and map `Hair_<STYLE>` in the client's shared part map. It appears on both
  bodies.
- Hair, facial hair and stubble have distinct base colours in the build (the client re-tints
  them): the optimizer merges identical materials, and each colour slot must stay its own.
- Clothing styles still tint one outfit per body; modular clothing meshes are future work and
  will follow the same pattern.
- Review sheets (`pnpm --filter @fch/client body-frame-shots`) hold the builder turntable at
  fixed angles through a debug-only handle (`__FCH_BUILDER__.holdYaw`).
- `PLACEHOLDER_RIG` remains as an alias for the male rig.
