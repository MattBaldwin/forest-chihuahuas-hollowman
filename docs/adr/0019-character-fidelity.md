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

2. **Scalp hair is one sculpted implicit solid; beards keep one shell**
   (`tools/optimize-assets/src/hair-sculpt.ts`, styles in `hair-styles.ts`). The art direction
   asks for stylized characters ("low-to-mid poly with strong shapes and painted-feel
   textures", not photorealism). Earlier passes missed it. Alpha-tested shells read as a helmet.
   Alpha strand cards read as blocky card ends and a veil over the cheek (review of 549c963).
   A mass with lock tubes laid over it (cb3bbcf) showed hard creases on 8-sided tubes, a
   jagged cut edge that followed the triangles above the forehead, flat sheen planes, and a
   straight cut in front of the ear: dated, slightly anime (owner review, PR #164).

   Options weighed: authored meshes from headless Blender, CC0 stylized hair meshes, or a
   better procedural path. No CC0 hair set matched both heads and every style. The chosen path
   is implicit modelling, as a sculptor would block hair in: each style is a signed distance
   field on a fine grid (0.75 % of the head box), meshed once at build time. It is offline,
   reproducible (seeded), tested, and needs no new third-party asset. Every join is a smooth
   min or max, so no crease exists in the shape before it is meshed:
   - **Mass.** The style's source volume (Quaternius strands plus a closed cranium cap) as a
     blurred envelope (`Envelope` in `hair-cards.ts`), joined with a thin layer that follows
     the skull, so the hair sits on the forehead and temples, not inside them.
   - **Hairline.** A slanted cutter, smooth-subtracted, takes the mass off the face along a
     keyed hairline (azimuth → height, smoothstep between keys): forehead, temples, sideburns
     in front of the ear, over the ear, the nape. The wall leans about 50°, so the hair tucks
     onto the skin with a rounded edge. There is no alpha cut on any sculpted style (`uv1` is
     0 everywhere). The forehead is of normal height, and the temples are full: the line
     sweeps from the forehead through the temple into the sideburn, stays close over the ear
     and comes down behind it, with no bare wedge. Short, messy and long hair have a **scalloped**
     front edge (`ScallopSpec`): overlapping rounded lobes lower the hairline over the
     forehead, so the fringe is a soft wave of locks lying on the skin. Separate fringe locks
     left V-notches and points between them (a sawtooth at 1:1).
   - **Clump grooves.** About 45 clumps follow the hair's flow from the crown. Each presses a
     rounded groove (a few millimetres) between clumps into the mass. The grooves are part of
     the shape, not of a texture, and are a little darker (`COLOR_0`).
   - **Shaped locks.** A style may add locks (`LockSpec`): elliptical tubes along smooth
     spines over the skull, staying broad and closing in a round lobe (`lockWidth`, with a cap
     as long as the lock is wide). No current style uses them. At the hair's budget, small locks
     got too few triangles and their tips read as angular spikes, so every fringe is now a
     scalloped hairline (above). Each lock's field is blurred on its own,
     then smooth-joined to the blurred mass, so it grows out of the hair with no seam. Thin
     locks at the temples and a lone face-framing lock on the long style read as daggers and
     tentacles; they were dropped, and the long style covers the ear instead.
   - **Ponytail.** The source's own tail is thin and broke up, so the style's volume is trimmed
     to 9 cm off the skin (`reach`) and a tail is sculpted in its place (`TailSpec`): three
     strands from a tie at the back of the head, smooth-joined so soft grooves run between
     them, along a slight S-curve, swelling past the tie and tapering to a rounded tip.
   - **Meshing.** Surface nets on the field, with vertices projected onto the zero level and
     each triangle wound by the field's gradient. The mesh is then clipped just above the skin
     (0.002 head-box units), splitting crossing triangles exactly at that level, so the
     hairline is an open border made of short, smooth segments. Specks under 1 % of the
     triangles are dropped. meshoptimizer first thins the border wherever that keeps it within
     about 0.4 mm (it had a vertex per grid cell, about half of all vertices once reduced, so
     the surface faceted). It then reduces the result to the budget with the border locked,
     guided by the field's normals, which every vertex keeps. The edge seen is the
     border itself. Where the hair instead ran into the head, the edge was where reduced hair
     triangles, or the skin's own large forehead triangles, crossed it: straight runs, a
     polygon at 1:1. Hair is sculpted per body, against that body's own head (the female head
     is smaller).
   - **One piece, one shader.** One primitive with the `Hair` material: one draw and one shader
     program per style. Each vertex carries its strand direction (`TANGENT`, the direction in
     which the flow coordinate grows), so the Kajiya-Kay band is smooth across triangles.
     Derivative-based directions were flat per triangle and showed as sheen planes. Meshes
     without the attribute (the buzz cut, facial hair) keep the per-pixel derivative
     direction. Hair casts no shadow in the look-dev portraits, as in play, where players
     cast none.
   - **Painted, soft shading.** The shading normals are the gradient of a lightly smoothed
     copy of the field, taken over 1.5 cells. The gradient of the raw trilinear field jumps at
     every cell face, which showed as fine ridges in the sheen. Scalp hair takes no strand
     normals or roughness streaks from the detail map, and only a trace of its albedo. Its
     colour variation is painted into `COLOR_0` instead: each clump is a little lighter or
     darker and warmer or cooler. The highlight is a broad, low dual-lobe Kajiya-Kay at
     roughness 0.72 (exponents 28 and 9). Its shift wanders slowly over the hair (bands some
     centimetres across), so the highlight breaks into broad patches, never a ruled line. The
     sheen is per material (uniforms, `SurfaceSpec.sheen`), so beards keep theirs and all
     hair still shares one program.
   - **Soft hairline on the skin.** The hair is darkest where it meets the scalp (contact
     occlusion baked into `COLOR_0`). The skin under and just beyond its border is shaded in
     the skin shader (`SCALP_LINE`, `characters/scalp.ts`): over about 1 cm it turns toward the
     hair's colour and darkens, with a few millimetres of contact occlusion. The border is the
     hair mesh's own open edge. It is found once per hair mesh and carried into each skin's
     bind-pose units through the head bone, so it holds in any pose. It is resampled to 48
     points and given to the skin material as uniforms. A new hairstyle or colour changes
     uniforms only: one skin program, no recompile.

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
- scalp hair goes from 3,200 to 2,650 triangles a style (the sculpt is reduced to it);
- the facial-hair base goes from 800 to 650 (about 1,300 with its shell).

|                                   | Male    | Female  |
| --------------------------------- | ------- | ------- |
| Body incl. head, LOD0 (triangles) | 10,030  | 9,371   |
| of which face: skin, eyes, brows  | 5,214   | 5,051   |
| Hair (sculpted; buzz cut 646)     | ≤ 2,650 | ≤ 2,650 |
| Facial hair (mustache 608)        | ≤ 1,312 | ≤ 1,312 |

- The heaviest look is 13,992 triangles (male, a 2,650-triangle style, the beard).
  `player-glbs.test.ts` enforces the 14k ceiling and the 3,200 cap on scalp hair.
- The six detail maps and the eye texture total about 1.5 MB as KTX2. Each player GLB is about 390
  KB. The base mesh is a build-time source only (`assets-src/.sources/makehuman/base.obj`);
  nothing new ships to the client.

### Hands (#211)

The close-up camera sees the flashlight hand from centimetres away, where about 750 triangles a
hand read as faceted paddles. The ceiling stays at 14k; triangles move inside it:

- the body's hands are a detail region (`DetailRegion` in `body-refine.ts`): the vertices skinned
  to the `Hand`, `Thumb`, `Index`, `Middle`, `Ring` and `Pinky` joints get a masked Taubin pass (40
  iterations) that rounds the source's boxy palm and fingers, and their own budget of 2,200
  triangles (about 1,100 a hand). The region's border with the forearm is locked while reducing,
  so the wrist seam stays watertight;
- folds across the knuckles and finger joints, and grooves between the fingers, are painted as
  vertex colour on the skin. Both come from the bind-pose joint positions, not from content IDs;
- shoes and trousers are refined to their source count (1.0×, error 0.05) instead of 1.1×, and the
  torso and forearms give up about 375 triangles. They are never framed closer than a metre.

Male body 3,396 (hands 2,200), feet 684, legs 734: the body including the head stays at 10,028 and
the heaviest look at 13,990. The female body grows by about 180, within its margin.

### LOW preset

With #28's camp (campfire, flashlights) merged, ten of these characters put the LOW camp view at
about 309k triangles, over its 300k budget (main alone: about 260k). LOW may give up smoothness
(`visual-quality-bar.md`), so on LOW the skin and the scalp hair keep half their triangles
(`SurfaceSpec.lowDetail`, agent's choice): `low-detail.ts` simplifies each such mesh's index
buffer at load with meshoptimizer, the open border locked so the neck seam and the hairline do not
move. The vertices, materials and programs are shared with the full mesh; only a second index
buffer is added. The simplifier (about 30 KB gzipped, with its WebAssembly) is imported only on
LOW. Medium and above are unchanged.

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
