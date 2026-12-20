# ADR 0019: Player-character fidelity (smoothed meshes, strand hair, detail materials)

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

## Budgets

|                                   | Male    | Female  |
| --------------------------------- | ------- | ------- |
| Body, LOD0 (triangles)            | 8,848   | 8,026   |
| Hair (base + shell; buzz cut 646) | ≤ 3,200 | ≤ 3,200 |
| Facial hair (mustache 608)        | ≤ 1,600 | ≤ 1,600 |

- The heaviest look on either body is about 13.65k triangles. `player-glbs.test.ts` enforces the
  14k ceiling.
- The six detail maps total about 1.5 MB as KTX2. Each GLB is about 430 KB.

## Consequences

- Faces keep Quaternius's stylized features (flat eyes, block nose). Better faces need a new CC0
  head mesh, or a sculpt that keeps the skeleton. That is outside this ADR.
- The women's head is open behind the hairline. The grafted scalp (ADR 0013) leaves a visible
  shading seam when the hair style is `NONE`.
- Re-running the compose step changes the GLBs. Review them with
  `pnpm --filter @fch/client character-fidelity-shots`, which captures the `/portraits` page
  (dev only) and the skin lineup close-ups.
