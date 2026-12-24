# ADR 0023: Render hot paths (camera collision, frame allocations, shader warm-up, store churn)

- Status: accepted
- Issue: #157
- Related: ADR 0006 (single player in a worker), ADR 0016 (atmosphere and quality presets)
- Amended by: ADR 0060 (the camera now queries its own world, without tree trunks)

## Context

The owner's priority is performance as the graphics scale. A performance audit of the game scene
found four hot paths that cost frame time or cause hitches no matter how good the GPU is:

1. The third-person camera ran 11 Three.js raycasts per frame against every collidable mesh. On
   the forest seed (about 23,000 static primitives) this measured about 3 ms per frame in Node and
   about 4.4 ms in the browser, and it ignored trees that were not meshes.
2. The per-frame code for interpolation, locomotion and the camera made new vectors, records and
   closures every frame (about 3.2 KB per frame with 50 entities), which feeds the garbage
   collector and causes periodic hitches.
3. Shader programs compiled the first time a material variant appeared (first character, first
   flashlight, first prop), causing a hitch mid-game.
4. The snapshot handler re-published entity records with new identities on every server tick, so
   HUD selectors that derive from entities re-rendered on every tick, even when nothing changed.

## Decision

1. **Camera collision queries the predictor's Rapier world.** `PhysicsWorld` gets two read-only
   queries, `sweepStaticSphere` and `castStaticRay`, filtered to fixed colliders only (character
   capsules never push the camera). They use Rapier's raw wasm API with persistent input objects,
   because the wrapped `castShape` makes about 1.5 KB of wasm-bindgen wrappers per call. The
   camera talks to a small `CameraCollider` interface: `PhysicsCameraCollider` attaches to the
   predictor's physics when prediction starts, and `MeshCameraCollider` (Three.js raycasts) stays as
   the fallback for scenes without a physics world. The camera's rules are unchanged: side sweep,
   boom sweep with the existing minimum distance, then a ground ray.
2. **The steady-state frame allocates nothing in our code.** Interpolation and locomotion gain
   `...Into` variants that write into caller-owned objects; locomotion weights are typed arrays
   indexed by state; `EntityDrawer` keeps the views in parallel arrays with reused scratch
   transforms; the camera sets `rotation` (order `YXZ`) instead of calling `lookAt`; the
   atmosphere mixes into scratch objects. The existing record-returning APIs stay for callers
   outside the frame. Two tests guard this: a counting wrapper around Three.js math constructors,
   and a heap-delta check in a plain Node child process (Vitest's module wrappers distort heap
   numbers). That check runs with the `AnimationMixer` included. Character views disable actions
   whose weight is zero (locomotion snaps weights under 0.2 % to zero once a blend settles), and
   set a weight only when it changes, which cut the mixer's growth from 6.4 MB to 2.8–3.7 MB per
   600 frames of 50 entities. The rest is inside three.js: V8 boxes the doubles returned by
   `AnimationAction._updateTime`, `_updateTimeScale` and `_updateWeight` once its inlining budget
   is spent (about 1.85 active actions per entity during walk/run blends). With a larger inlining
   budget (`--max-inlined-bytecode-size-cumulative=4000`) the same run grows 0.55 MB, which shows
   the source. The test caps mixer-included growth at 4.1 MB (worst run plus 10 %) and our code
   alone at 96 KB.
3. **Shaders compile behind the loading screen.** `warmShaders` adds one stand-in for each
   character body, runs `renderer.compileAsync` with frustum culling off and one instance per
   instanced mesh, with the post stack's scene target bound (a program's variant depends on the
   output colour space, and play draws into that linear target, not the sRGB canvas), then renders one ordinary (culled) frame through the post pipeline, because
   shadow depth and post-pass programs only exist after a real render. An unculled frame of the
   whole forest stalled the software-rendered CI browser, so the frame is drawn as the game draws
   it. The warm-up is skipped on a software rasterizer (SwiftShader in CI, llvmpipe), where
   compiling everything up front costs seconds of loading and hides stalls nobody would notice
   among slow frames. A Playwright check forces it there and asserts that loading adds no
   programs after the warm-up, and that the count does not grow during the first 10 s of play.
4. **The store receives only changed slices, with structural sharing.** The entity mirror keeps the
   previous object for any entity whose data has not changed, and caches its record until
   something changes. `changedSlices` drops unchanged slices before `publishGameState`, which skips
   an empty patch. Selectors therefore keep their output identity and do not re-render.
5. **Quality follow-ups from #152.** Every preset creates the canvas with `antialias: false`: the
   game anti-aliases in its post stack (MSAA on the scene target, SMAA on Low), where canvas MSAA
   only cost memory. The scenes without the post stack (menu, lobby, builder, ending) draw through
   `AntialiasedPath`, an `EffectComposer` with the preset's MSAA and then SMAA or a copy to the
   canvas, with no tone mapping so their look is unchanged. Every scene is therefore
   anti-aliased on every preset; before, those scenes were aliased on Low and Medium. The unused
   `bloomResolutionScale` setting is removed (it has no effect with mip-map blur). The dynamic
   resolution budget follows the measured display refresh (the lowest sustained median frame time):
   on a display between 45 and 60 Hz the budget is the refresh interval rather than 16.7 ms, so a
   50 Hz display no longer drives the render scale to its floor. A measured rate under 45 Hz is
   more likely a slow GPU than a slow display, so it is not trusted and the 60 fps budget stays.

## Consequences

- Camera collision costs about 0.014 ms per frame on the forest seed instead of about 3 ms, and it
  now includes trees.
- New per-frame code has to follow the "write into a passed-in object" pattern, or the allocation
  tests fail. Code that runs once per event can keep returning new objects.
- `PhysicsWorld` owns a few raw Rapier objects for queries; `dispose()` frees them.
- Loading takes under a second more (23 programs in about 350 ms in the software-rendered CI
  browser) in exchange for no compile hitches during play.
- A new scene must draw through `AntialiasedPath` or `PostPipeline`, never `renderer.render`
  straight to the canvas; `scene-antialiasing.test.ts` checks every scene that has no post stack.
- The menu, lobby and builder now pay for a scene render target and one full-screen pass, which
  is small next to the game scene.
