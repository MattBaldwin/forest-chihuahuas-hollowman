# ADR 0019: Player-character fidelity (smoothed meshes, CC0 base-head faces, stylized hair, detail materials)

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
   - smooth the borders between materials (necklines, cuffs, hems) as curves: each border vertex
     moves toward the middle of its two border neighbours, so a neckline is a clean line, not the
     source's zigzag (it read as a torn edge at the base of the neck);
   - recompute normals with a crease angle (auto-smooth).

   The runtime cost is only the triangle count. Source UVs and vertex colours are dropped; the
   client never used them.

2. **Scalp hair is stylized: an opaque mass with sculpted locks; beards keep one shell**
   (`tools/optimize-assets/src/hair-cards.ts`). The art direction asks for stylized characters
   ("low-to-mid poly with strong shapes and painted-feel textures", not photorealism). Two
   earlier passes missed it. Alpha-tested shells read as a helmet. Alpha strand cards (a
   photoreal technique) read, at this budget, as blocky card ends, streaks down the neck and a
   veil over the cheek (supervisor review of 549c963). Every scalp style except the close crop
   is now built from its source volume (strands plus a closed cap from the cranium) like this:
   - **Envelope.** The volume's signed distance field (unknown cells filled from the grid's
     border inward), grown by 2 cm so thin locks survive, then blurred. Its zero level is a
     smooth outer envelope: spikes round off into soft clumps, the gaps between strips close, and
     the cap under the strands has no surface of its own.
   - **Mass.** The volume, reduced to about 800 triangles, moved onto the envelope a little
     below it and shaded with the envelope's own normals, so its facets never show. It is cut
     away in front of the ears below the brow (the source volumes close there in thin pointed
     sideburns that read as dark wedges) and back from the forehead (its outline there follows
     its reduced triangles, angular). Every open edge is cut back to a clean line: the second UV
     set's u rises to 1 over 2 to 3 cm toward an open edge, and the client alpha-tests it at
     about 0.47 with alpha-to-coverage, which three sharpens over the pixel footprint. A soft
     gradient there showed as translucent steps under 4× MSAA.
   - **Locks.** About 20 sculpted locks fill the rest of the style's 2,650 triangles. Each is a
     closed tube with an elliptical cross-section (8 around, 6 segments, a third as thick as it
     is wide), smooth analytic normals, and a width that follows `lockProfile`: full near the
     root, then tapering to a point. A lock never ends square. Roots are spread by
     best-candidate sampling, weighted toward the front of the crown so that fringe locks sweep
     forward and down over the forehead. Each lock walks down the hair's flow over the envelope
     (from above the crown, out and down with gravity, a little random turn), re-projected every
     step. The spine is smoothed and re-seated, so there are no kinks or twists. A lock stops
     where it would leave the surface, turn under it, round a sharp rim, reach the face below
     the brow (at a height drawn per lock, so a fringe ends unevenly) or reach the cheek where
     the mass was cut. A lock that stops early is no wider than half its length: a slender
     spike, not a chip. Roots sink into the mass, and the middle stands just off it. Undersides
     and roots are a little darker (`COLOR_0`).
   - **One piece, one shader.** Mass and locks are one primitive with the `Hair` material: one
     draw and one shader program per style, opaque except for the edge cut. The strand map
     paints only broad, soft streaks into it (a low hair-flow repeat, mild albedo and normal
     detail). The Kajiya-Kay highlight band runs along each lock's flow, plus a gentle rim of
     each light (`HAIR_HIGHLIGHT.rim`). Hair casts no shadow in the look-dev portraits, as in
     play, where players cast none.

   Facial hair keeps the base plus one alpha-tested shell (`FacialHairShell`). Stubble stays one
   translucent layer. Parts stay in one shared map for both bodies (ADR 0013), with no per-frame
   hair lists.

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

5. **Faces come from a CC0 base head with real anatomy** (`tools/optimize-assets/src/mh-head.ts`,
   fitted by `head-sculpt.ts`). The Quaternius heads are about 400 flat triangles with eyes and
   brows painted on, and no mouth at all; a first pass re-meshed them from a blurred distance
   field, but that only rounded a mannequin: no lips, a ridge for a nose, corners on the jaw. The
   face is now the head of **MakeHuman's `hm08` base mesh** (CC0, `pnpm assets:fetch`), which has
   lips with corners and a closed mouth line, a nose with bridge, tip and nostrils, eyelids that
   wrap the eyeballs, a smooth jaw and real ears. For each body:
   - **Load.** The head above the neck is triangulated, its neck ring extruded straight down
     (a clean column, no shoulders), and faces nobody can see are dropped by ray tests against
     an occupancy grid (mouth bag, nasal cavity, the socket behind the eyeballs). Faces just
     inside the lips are always kept, so the mouth line is the dark inside of the mouth, never a
     hole. About 6.4k triangles.
   - **Stylize.** Soft local warps (like sculpting brushes, `HM08_STYLE`): eyes 16% larger, a
     slightly smaller nose, a shorter mid-face. Each body frame adds its own (`HM08_FRAMES`): a
     heavier brow ridge, nose, jaw and chin on the masculine face; larger eyes, fuller lips and a
     smaller nose, jaw and chin on the feminine one. (MakeHuman's own gender targets are not in
     its source repository.)
   - **Ears** keep the base head's shape in full: the fit leaves the whole ear alone (the first
     pass stopped short of its top, which the fit stretched into a point).
   - **Fit.** The source head (its skin, the women's crown graft and the body's neck, joined
     and blurred as a distance field) is the target. The base head is scaled by the two heads'
     frames (eyes, ears, crown, back of the skull), then each vertex moves toward the field
     through a _smoothed_ displacement (normalized Laplacian smoothing over the mesh, coarse to
     fine): the skull, the back of the head and the neck take the source's shape (so hair caps
     fitted to it still sit right, and the neck wraps the body's neck), while the face and ears
     (weight 0) keep their own detail and are carried along smoothly. The jaw line is the base
     head's own, so it has no corners.
   - **Neck.** Below the jaw the fitted neck is Taubin-smoothed: fitting it to the blurred field
     left shallow vertical ridges that caught firelight as hard creases. Where the body has neck
     skin of its own (the women's open neckline), the two necks cross at one seam just above the
     bottom of the head's neck. Above the seam the body's skin is pulled in toward the neck's
     axis, below it the head's neck is pulled in under the body's. The head's trimmed edge is
     hidden, and the visible join is a smooth crossing of two surfaces with nearly the same shape
     and shading (`tuckUnderHead`).
   - **Skin, shading and outline.** Material groups come from the nearest source triangles, as
     before. The base mesh's own jaw, cheek and cranium are coarse polygons (even unreduced,
     the hm08 head showed corners in its outline at close-up), so before the reduction they get
     8 iterations of Taubin smoothing, masked away from the eyelids, lips, nose and ears
     (`FaceSpec.keepDetail`). meshoptimizer then reduces the skin to 2,150 triangles, keeping a
     subset of the vertices, each with its full-resolution normal. Last, **silhouette-aware
     tessellation** (`pnTessellate`): an edge along which the surface turns, far enough that its
     chord strays from the curve by more than 0.16% of the head's extent (its sagitta, about
     length × angle / 8), is split at the midpoint of its PN-triangle curve, three passes, with
     quadratic PN normals. PN curves are tangent to every vertex's plane, so the outline has no
     corners, and triangles go only where the surface curves (about 4.4 to 4.6k in all). Skin
     weights are then taken from the source for every vertex.
   - **Painted skin.** Lips (deeper and redder, with a cupid's bow), a flush on the cheeks, nose
     tip and ears, a soft dark lash line on the upper lid and the inside of the mouth are vertex
     colours (`COLOR_0`), multiplied into the tinted skin colour, so every skin tone keeps its
     own hue. The client's detail material keeps `vertexColors` from the loader.
   - **Eyes** are the base head's eye spheres, carried and scaled like their sockets (the
     procedural `eye.ktx2`: sclera, a light hazel iris with fibres and a limbal ring, pupil).
     The client's eye shader samples the iris with parallax (it lies behind the cornea), shades
     the top of the eyeball under the upper lid and the corners deeper in the socket, gives the
     sclera the skin's wrapped diffuse (so it never drops to black by firelight), and adds a
     sharp cornea catchlight from each light where the lids leave the eye open (`EYE`). The
     first eyes, a plain glossy map, read as dark holes by firelight.
   - **Brows** are cards along the base head's brow ridge (a spline, 12 samples, five rows
     across) on a new `brow` surface kind: blended, not alpha-tested, with opacity from the
     strands and a feather value that fades the edges and the tail. Soft, not jagged.
   - **Facial hair** was cut from the source heads, which had no mouth: each piece is moved so
     the moustache sits between the nose and the upper lip, then every vertex keeps its height
     above the old skin, measured from the new face (`conform`). Stubble avoids the lips.

   Appearance options are unchanged: skin tone, hair and facial hair tint the same material
   names, so old saves load as before.

## Budgets

The art direction's player-character budget is 10–14k triangles at LOD0. The ceiling stays at
14k. The face takes the largest share, because players see it up close in the builder and over
the shoulder, and its outline must be smooth there. The supervisor reviews of 0546fcb and
549c963 found corners in the jaw and chin outline; silhouette tessellation brings the head to
about 5.1–5.2k. To pay for it:

- the body refine drops from 1.35× to 1.1× its source triangles (about 900 fewer: torso, legs and
  feet, under clothing, seen at turntable distance, where no faceting shows);
- scalp hair goes from 3,200 to 2,650 triangles a style (locks fill it to within one lock);
- the facial-hair base goes from 800 to 650 (about 1,300 with its shell).

|                                   | Male    | Female  |
| --------------------------------- | ------- | ------- |
| Body incl. head, LOD0 (triangles) | 10,030  | 9,371   |
| of which face: skin, eyes, brows  | 5,214   | 5,051   |
| Hair (mass + locks; buzz cut 646) | ≤ 2,601 | ≤ 2,601 |
| Facial hair (mustache 608)        | ≤ 1,312 | ≤ 1,312 |

- The heaviest look is 13,943 triangles (male, the ponytail, the beard).
  `player-glbs.test.ts` enforces the 14k ceiling.
- The six detail maps and the eye texture total about 1.5 MB as KTX2. Each player GLB is about 390
  KB. The base mesh is a build-time source only (`assets-src/.sources/makehuman/base.obj`);
  nothing new ships to the client.

## Consequences

- Faces have real anatomy at about 3k triangles; the head keeps its skeleton, Head/Neck weights,
  hair mount and every appearance option on both frames.
- There is one eye colour. Adding one to the appearance would be an additive protocol change: a
  tint on the iris only.
- The faces have no morph targets yet (`RigAppearance.faces` stays empty). The hm08 topology
  would take MakeHuman-style expression targets later.
- Re-running the compose step changes the GLBs. Review them with
  `pnpm --filter @fch/client character-fidelity-shots`, which captures the `/portraits` page
  (dev only): every hair and facial hair style (each hairstyle also in close-up on both frames
  and three-quarter on each frame), the face sheets, face close-ups of every skin
  tone on both frames by firelight and moonlight (`/portraits?close=N&light=fire|moon`), a
  three-quarter face of each frame (`/portraits?hero=1|2&yaw=three-quarter`), a 1:1 crop, and
  the skin lineup in the look-dev forest.
