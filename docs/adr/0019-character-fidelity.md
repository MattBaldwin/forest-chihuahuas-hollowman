# ADR 0019: Player-character fidelity (smoothed meshes, CC0 base-head faces, hair cards, detail materials)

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

2. **Scalp hair is cards over a smooth envelope; beards keep one shell**
   (`tools/optimize-assets/src/hair-cards.ts`). A first pass drew the Quaternius hair volumes
   with an alpha-tested shell. Spiky, faceted shells with streaky texture read as a helmet, and
   shell strands hung down the forehead as dark slivers. Every scalp style except the close crop
   is now built from its source volume (strands plus a closed cap from the cranium) like this:
   - **Envelope.** The volume's signed distance field (unknown cells filled from the grid's
     border inward), grown by 2 cm so thin locks survive, then blurred. Its zero level is a
     smooth outer envelope: spikes round off into soft clumps, the gaps between strips close, and
     the cap under the strands has no surface of its own.
   - **Under-layer.** The volume, reduced to 800 triangles and moved onto the envelope, a little
     below the cards, and shaded with the envelope field's own normals, so its facets never
     show as flat planes (`Hair` material, alpha-to-coverage without an alpha test). Its second
     UV set's u is an **edge fade**: within 5% of the head box of any open edge (a hairline on
     the scalp, or the free end of a lock) it fades out as a soft gradient, slightly unevened by
     the strand map. Cutting it per strand drew a comb of blunt strand ends. In front of the ears
     below the brow it fades out too: the source volumes close there in thin pointed sideburns
     with no open edge, which drawn solid read as hard dark wedges on the cheek (and, on the
     long style, as a flat face-framing slab). Cards are seeded more densely over every faded
     edge, so the hair there is strands.
   - **Cards** (`HairCards`, double-sided, alpha-to-coverage) fill the rest of the style's 2,850
     triangles, about 270 cards of four segments. Each starts at a random point on the volume
     (fixed seed; seeds on the fringe and near the under-layer's free edges are kept more often)
     and walks down the hair's flow over the envelope: from above the crown, out and down with
     gravity, a few degrees of random turn. It stops where it would leave the surface, turn under
     it toward the skull, or reach the face below the brow, at a height drawn per card, so a
     fringe ends in uneven locks rather than one line. Both sides of every card are projected
     onto the envelope, so a card wraps the head's curvature. Cards are tapered (the tip 50%
     narrower), each on its own layer 0.6 to 3 cm above the envelope, deeper layers slightly
     darker (`COLOR_0`), and wound so their faces point out of the hair (the first cards were
     wound inward, and double-sided lighting lit them from inside: black). Every card shows one
     whole clump of its own map (`hair-card-detail`, below) from root to tip, however long it is:
     it fades in at the root and ends in the clump's soft, uneven tips, never a cut edge.
   - **Strand highlights.** Every hair kind (cards, under-layer, beards) adds Kajiya-Kay
     highlights along the strand direction, which comes from the flow UVs' screen-space
     derivatives: a sharp, light band shifted toward the tips and a broad, hair-tinted one shifted
     toward the roots (`HAIR_HIGHLIGHT`). Hair gets its band of light instead of a plastic spot.

   **The card map** (`hair-card-detail`, issue #151 review) holds four clumps side by side: 17
   to 21 overlapping strands 9 to 15 texels wide with round normals and a tone each, a solid
   body that separates into strands only toward its edges and its tips, and an alpha falloff at
   every strand's end. Strand detail stays several pixels wide on screen, so it never aliases
   into a comb (the first cards tiled about 460 one-to-two-texel strands across the same width).
   Coverage goes straight to multisample coverage (no threshold, so strand ends keep their
   partial coverage). Each strand's highlight is shifted and weighted by its own tone, so the
   strand-direction (Kajiya-Kay) highlight, constant along a straight card, never lights a card's
   whole rectangle evenly. Minified, the client scales coverage by the mip level's
   **coverage-preserving factor** (Castaño): the build box-filters the map's alpha down its mip
   chain and finds, per level, the scale at which as many texels pass 0.5 as at level 0
   (`hair-card-coverage.generated.json`, checked against the map by a test). The shared strand
   map (`hair-detail`, under-layer and beards) was cut to about 140 strands 5 to 11 texels wide
   for the same reason.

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
     (`FaceSpec.keepDetail`). meshoptimizer then reduces the skin to 2,500 triangles, keeping a
     subset of the vertices, each with its full-resolution normal. Last, **silhouette-aware
     tessellation** (`pnTessellate`): an edge along which the surface turns, far enough that its
     chord strays from the curve by more than 0.18% of the head's extent (its sagitta, about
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
the shoulder, and its outline must be smooth there. The supervisor review of 0546fcb found
corners in the jaw and cheek outline at 3k; silhouette tessellation brings the head to about
4.6k. To pay for it:

- the body refine drops from 1.35× to 1.1× its source triangles (about 900 fewer: torso, legs and
  feet, under clothing, seen at turntable distance, where no faceting shows);
- carded hair goes from 3,200 to 2,850 triangles a style (cards fill it to within one card);
- the facial-hair base goes from 800 to 650 (about 1,300 with its shell).

|                                          | Male    | Female  |
| ---------------------------------------- | ------- | ------- |
| Body incl. head, LOD0 (triangles)        | 9,806   | 9,137   |
| of which face: skin, eyes, brows         | 4,990   | 4,817   |
| Hair (under-layer + cards; buzz cut 646) | ≤ 2,850 | ≤ 2,850 |
| Facial hair (mustache 608)               | ≤ 1,312 | ≤ 1,312 |

- The heaviest look is 13,966 triangles (male, the messy style, the beard).
  `player-glbs.test.ts` enforces the 14k ceiling.
- The seven detail maps and the eye texture total about 1.6 MB as KTX2. Each GLB is about 580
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
