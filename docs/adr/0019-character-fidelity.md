# ADR 0019: Player-character fidelity (smoothed meshes, sculpted heads, strand hair, detail materials)

- Status: accepted
- Issue: #151

## Context

The owner's quality bar (`docs/design/visual-quality-bar.md`) rules out low-poly, flat-coloured
characters. The player bodies from #136 (ADR 0013) were Quaternius CC0 meshes: about 4.6k
flat-shaded triangles, a single colour per material, and hair made of solid blocks. #151 has to
bring them up to the bar without changing the skeleton, the animation set, or the rule that every
hairstyle and facial hair style works on both bodies.

## Decision

1. **Smooth at build time, not at runtime.** `pnpm assets:compose-players` now runs every skinned
   mesh and every hair piece through `tools/optimize-assets/src/smooth-mesh.ts`:
   - weld the corners the flat shading split;
   - add curvature by adaptive PN-triangle edge splitting. Only edges whose end normals differ by
     more than a threshold are split. Edges sharper than a crease angle stay hard. New vertices
     average their ends' skin weights (top four kept, renormalized), so the mesh still deforms on
     the same skeleton;
   - relax heads with Taubin λ/μ smoothing, which does not shrink the mesh. Material-group borders
     and open edges stay locked;
   - reduce back to a triangle budget with meshoptimizer's attribute-aware simplifier (borders
     locked, so material seams cannot open);
   - recompute normals with a crease angle (auto-smooth).

   The runtime cost is only the triangle count. Source UVs and vertex colours are dropped; the
   client never used them.

2. **Hair is a closed cap, the strands and one alpha-tested shell.** Every style except the close
   crop gets hair-flow UVs (azimuth and polar angle around the skull; triangles that cross the seam
   get their own vertex copies). A closed cap from the cranium sits under the strands, so no scalp
   shows between cards. A second primitive (`HairShell` / `FacialHairShell`, `alphaMode MASK`) is
   offset along the normal. It is alpha-tested against the strand-height channel with
   alpha-to-coverage, so the outline breaks into strands. Stubble stays one translucent layer.
   Parts stay in one shared map for both bodies (ADR 0013), with no per-frame hair lists.
3. **Packed detail maps + one `DetailMaterial`.** Each surface gets one 512² map:
   - RG: tangent-space normal (OpenGL convention).
   - B: roughness.
   - A: albedo detail (0.5 is neutral), or strand height for hair.

   Maps are encoded as **linear** UASTC KTX2 (RDO, Zstd, mipmaps), and `isDataTexture` in the
   optimizer routes every `*-detail.png` there. Cloth uses Poly Haven CC0 scans (cotton jersey,
   denim, leather). Their albedo is high-passed, so tiles don't repeat a pattern of light and dark
   patches. Skin, hair and macro cloth folds are generated with a seeded RNG
   (`pnpm assets:character-textures`). The client's `DetailMaterial` (`apps/client/src/characters/surfaces.ts`) extends
   `MeshStandardMaterial` through `onBeforeCompile`:
   - skin and cloth sample their map triplanar in bind-pose object space, scaled to metres per mesh
     (`meshUnitScale`, because quantized meshes have arbitrary units). Hair uses its flow UVs;
   - a derivative-based tangent frame, so the meshes need no tangents;
   - skin replaces three's direct diffuse term with a wrapped, red-shifted one (a cheap
     subsurface look under fire and moonlight).

   The `SHADER_HOOKS` it expects are tested against three's chunks, so a three upgrade that moves
   them fails CI instead of rendering wrong.

4. **Data, not code, chooses the surfaces.** `RigAppearance.surfaces` (additive) maps a material
   name to a `SurfaceSpec`. `rigAssets` loads the referenced maps with the rig. Nothing branches
   on a content ID.

5. **Heads are re-sculpted, not refined** (`tools/optimize-assets/src/head-sculpt.ts`). The
   source heads were too coarse to refine: about 400 flat triangles, with eyes and brows painted
   on as black slabs. The women's head was also open behind the hairline. Each head is rebuilt
   in Head-bone space:
   - Every skin surface is turned into a signed distance field: the head's own skin, the back of
     the men's cranium (women only, so a bald head has no seam), and the top of the body's neck
     pushed out a little, so the body never shows through under the chin. Each surface's field
     uses angle-weighted pseudo-normals; the union is the minimum. Cells far from any surface are
     sorted inside or outside by casting rays along the six axes. Below the neck cut, the field
     carries straight down.
   - The field is blurred (Gaussian), which gives smooth nose, jaw and cheek forms, and eye
     sockets are carved after the blur.
   - The surface is re-meshed (surface nets), relaxed (Taubin) and reduced to about 1.8k
     triangles (meshoptimizer). Shading normals come from the blurred field's own gradient, so the
     reduced mesh's broad facets don't show up close.
   - Material groups come from the nearest source triangle. Skin weights are an inverse-distance
     blend of the four nearest source vertices, so the head deforms on the same Head/Neck joints.
   - **Eyeballs** are UV-sphere front caps, rigid to the Head joint. They use a procedural
     `eye.ktx2` (sclera, hazel iris with fibres and a limbal ring, pupil) on a new `eye` surface
     kind: a plain glossy colour map (roughness 0.08), so the lights leave a catchlight. The
     sockets are shorter than the eyeball, so skin lids cover its top and bottom.
   - **Brows** are ribbon cards projected onto the brow ridge, with three vertices across. They
     use the hair shell material (`Eyebrows` → `hairShell`): strands run along the brow, and the
     shell layer rises toward the edges and ends, so the brow feathers out. The hair colour still
     tints them.

   Appearance options are unchanged: skin tone, hair and facial hair tint the same material
   names, so old saves load as before. The `Scalp` node is gone, but the client never referenced it.

## Budgets

|                                   | Male    | Female  |
| --------------------------------- | ------- | ------- |
| Body incl. head, LOD0 (triangles) | 9,204   | 8,388   |
| of which head: skin, eyes, brows  | 2,486   | 2,080   |
| Hair (base + shell; buzz cut 646) | ≤ 3,200 | ≤ 3,200 |
| Facial hair (mustache 608)        | ≤ 1,600 | ≤ 1,600 |

- The heaviest look on either body is about 13.9k triangles. `player-glbs.test.ts` enforces the
  14k ceiling, so the male head has no room to grow without taking triangles from the body or
  the hair.
- The six detail maps and the eye texture total about 1.5 MB as KTX2. Each GLB is about 430 KB.

## Consequences

- Faces keep Quaternius's proportions (a strong jaw on the men, a small chin on the women),
  smoothed. Their silhouettes are still about 2k triangles: the jaw outline shows a few corners in
  extreme close-up, but the shading is smooth.
- There is one eye colour. Adding one to the appearance would be an additive protocol change: a
  tint on the iris only.
- Re-running the compose step changes the GLBs. Review them with
  `pnpm --filter @fch/client character-fidelity-shots`, which captures the `/portraits` page
  (dev only), the face sheets of every skin tone on both frames (`/portraits?faces=1|2`), a 1:1
  crop of one sheet, and the skin lineup close-ups.
