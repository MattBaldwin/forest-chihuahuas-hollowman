# ADR 0029: The game load waits out a lost WebGL context

- Status: accepted (agent's choice, within #177)
- Issue: #177
- Related: ADR 0024 (load marks), ADR 0025 (texture regeneration on restore), ADR 0028 (e2e
  diagnostics)

## Context

Phones lose the WebGL context routinely: when the tab goes to the background, or when GPU
memory runs short. If that happened while the game scene loaded, the load threw
`Cannot read properties of null (reading 'alpha')` and the player never reached the HUD.

- `postprocessing`'s `EffectComposer` reads `renderer.getContext().getContextAttributes().alpha`
  in `setRenderer` and in every `addPass`.
- WebGL returns `null` from `getContextAttributes()` while the context is lost.
- So building the game's `PostPipeline` (or any scene's `AntialiasedPath`) during a loss threw.
- Other GPU steps of the load did not throw but went wrong quietly:
  - Impostors baked during a loss stay empty.
  - With `KHR_parallel_shader_compile`, the shader warm-up's `compileAsync` polls programs that
    never answer, so the load hangs if the context does not come back.

## Decision

1. **Context attributes stay readable through a loss.** `keepContextAttributes(renderer)` in
   `engine/context-loss.ts` wraps the context's `getContextAttributes`. When the real call
   returns `null`, the wrapper returns the last answer from the live context.
   - A context's attributes are fixed when it is created and are the same after a restore, so
     the last live answer is the right one.
   - `Renderer` calls it right after creating the context, while the context is live.
     `PostPipeline` and `AntialiasedPath` call it too, so a stack built on another renderer is
     covered. The call is idempotent.
   - A context first seen already lost answers three.js's default attributes.
2. **The load waits for a live context between its steps.** The game scene wraps its load in a
   `contextGuard`. Each step between GPU work (the terrain, the vegetation and impostor bakes, the
   post stack, each warm-up texture) waits in `gpu.live()`. That resolves at once while the
   context is live, and otherwise on `webglcontextrestored`. The shader warm-up is raced against
   the guard, so a context that never answers cannot hang it.
3. **A context that does not come back ends the load in the normal error message.**
   - After `CONTEXT_RESTORE_TIMEOUT_MS` (20 s) the guard fails the load with
     `GraphicsContextLostError`.
   - The time counts only while the page is visible: a phone restores the context when the
     player returns to the tab.
   - The menu shows the error's player message, and Play tries again.
   - A failed load now unloads itself (session, views, scenery, post stack and the texture
     listener). It releases the lantern and rigs only if it acquired them, so the page's prefetch
     references are left alone.
   - End-to-end tests shorten the wait with `window.__FCH_CONTEXT_TIMEOUT_MS__` (debug builds
     only).
4. **The texture-restore listener (ADR 0025) is added when the load starts**, not after the
   vegetation. The impostor bakes upload the bark and card textures, which then free their
   pixels. A restore during the load must give those textures their pixels back too.

5. **The far trees' billboards are baked again after a restore.** They are render-target
   textures, and a restore does not bring back what was drawn into them (they sampled as empty).
   - On `webglcontextrestored`, the game scene first restores the texture pixels
     (`restoreTextures`), because the bake draws with the bark and card textures. Then it calls
     `VegetationView.rebakeImpostors()`, which bakes each species again into a fresh texture and
     frees the lost one. This covers a loss during the load and during play.
   - A restore while the vegetation is still being built is finished by the load, once the view
     exists. A restore before the bakes start does not trigger a re-bake.
   - These billboards are the only render-target textures that are not redrawn every frame. The
     post targets and shadow maps are redrawn each frame.
   - Debug builds expose `window.__FCH_IMPOSTORS__()`. It draws each billboard into a small target
     and reads back how much of it the alpha test keeps and how bright that part is.

## Consequences

- `context-restore.spec.ts` loses the context at each `fch:game:*` mark and restores it 1.5 s
  later. Each case must reach the HUD with a lit forest floor.
  - The loss happens inside the `performance.mark` call, so the load's next statement already
    runs on a lost context.
  - A separate case never restores the context. It expects the error message, then restores the
    context and checks that Play reaches the HUD.
  - The cases add about 2.5 minutes to the e2e job.
- `tests/context-loss.test.ts` builds the real `postprocessing` composer against a stand-in
  context that returns `null` attributes. It checks that a bare composer throws and that the
  game's paths do not.
- The e2e cases (each load mark, and the loss during play) also check every billboard with
  `__FCH_IMPOSTORS__`. A billboard must keep between 1% and 90% of its pixels, lit. Real
  billboards keep 3–36%. Lost ones read 0%, and so does every billboard after a restore without
  the re-bake.
- `tests/context-loss.test.ts` also checks that `rebakeImpostors` bakes each species again into a
  new texture and frees the old one.
