# ADR 0049: Shaders write only finite colours; bloom drops non-finite texels; WebKit luminance guard

- Status: accepted
- Issue: #215
- Related: ADR 0034 (capability-checked render formats, #191), ADR 0016 (atmosphere and
  quality presets)

## Context

After #191 was fixed, the owner's iPhone again showed the HUD over a black game scene, this time
by DAY. CI's WebKit job (Pages workflow) still passed.

We bisected in real WebKit (GitHub's Linux runner; the build agents' sandbox cannot download it),
across f90f7f8 (the #191 fix) and every merge since. The scene was black at **every** commit when
run at **Medium**, the default preset and the one a phone gets. The only WebKit test ran at
`quality=low`, which has neither MSAA nor bloom. With `?debug=gl` and switches for each part of the
post stack, the frame went black only when MSAA, bloom and half-float targets were all on.
Turning off any one of them brought it back (luma 3.4 → 38–100).

Reading the resolved scene target back as floats showed why: 300–1,500 NaN pixels in the scene,
none without MSAA. The bloom's luminance pass copied them, and its mip chain blurred them level
after level until every pixel of the upsampled bloom was NaN (497,016 of 497,016). The composite
was then black everywhere. Hiding objects one group at a time found the writer: the flashlight
cone's `pow(1.0 - vAlong, 1.6)`.

The mechanism is general. With MSAA, a pixel is shaded when any of its samples is covered, but its
varyings are evaluated at the pixel centre, which can lie outside the triangle. They are then
_extrapolated_ past the values at the vertices: `vAlong`, clamped to [0, 1] in the vertex shader,
reaches slightly above 1. `pow()` of a negative base is undefined, and GPUs return NaN. An RGBA8
target clamps NaN away. A half-float target keeps it, and additive blending and the bloom spread
it. Other `pow()` calls could do the same. The campfire's flame and smoke cards use
`pow(uv.y, 0.85)` on an extrapolated `vUv`. The sky's twilight term
`pow(dot(...) * 0.5 + 0.5, 3.0)` can round below 0 (more likely at fp16 `mediump`, which iOS
really uses), and `0 × NaN` is still NaN, so it matters in DAY too. Where it rounds below 0
depends on the phase's twilight direction, and the owner reported DAY.

Which pixels go NaN depends on the GPU, its precision and the camera. That explains why Linux
WebKit shows the failure at f90f7f8 while the owner's phone did not. Nothing in a single merge
flips it.

## Decision

1. **Fix each NaN source where it is written.** A shader never takes `pow()`, `sqrt()` or `log()`
   of a value that interpolation or rounding can push out of the function's domain. It clamps the
   argument first: the flashlight cone (`vAlong`), the campfire cards (`vUv`) and log charring
   (`vColor.r`), and the sky's twilight term. A new shader follows the same rule.
2. **The bloom reads only finite texels** (`finiteBloomInput`, `post-pipeline.ts`). The bloom's
   luminance pass is its only read of the scene. That read goes through `fchFiniteTexel`, which
   turns a texel with a NaN or infinite colour channel black. It tests the exponent bits
   (`floatBitsToUint`), because a fast-math compiler may fold `isnan()` or `x != x` to false. A new
   NaN source then costs its own few pixels, not the whole frame. If a `postprocessing` upgrade
   changes the shader text the guard patches, the game still draws: `finiteBloomInput` warns and
   `?debug=gl` shows `post.bloomInput=UNGUARDED`, and the unit test that pins the guard against
   the real library fails.
3. **A real-WebKit luminance guard on every pull request** (`tests/e2e/webkit/luminance.spec.ts`,
   the `webkit` job in `ci.yml`). It uses an iPhone 13 portrait viewport, with touch. It sets no
   `quality`, so the game picks its default as on a phone, and the test asserts that this is
   Medium with a multisampled half-float target. It checks the canvas's mean luminance by DAY
   (> 40) and at NIGHT by the camp (> 12). Broken frames measured 3.4. It draws at Medium's dynamic-resolution floor
   (`?dynres=0.6`, where a phone's 30 fps touch target takes it) so the runner's software GL
   loads and draws in time; the pipeline (MSAA, bloom, half float) is the same. It measures the
   drawn frame in the frame (`?debug=gl`), not with a page screenshot: headless WebKit's
   screenshots of a WebGL canvas without `preserveDrawingBuffer` can show a stale or cleared
   buffer (review captures force it on, test-only).
4. **`?phase=` test launch** (`sim.setStartPhase`, gated exactly like `?kit=1`: dev, e2e and
   preview builds only). It starts Day 1 at another phase, so the guard and captures can reach
   NIGHT without waiting seven minutes. The sim still owns the clock. The option only picks where
   it starts, before the first tick.

## Consequences

- The game scene renders at Medium and above in WebKit, by day and night. Visual output is
  otherwise unchanged: the clamps change only pixels that were NaN.
- Any future shader NaN at Medium and above is caught by the guard in WebKit, and cannot black
  out a whole frame on a device the guard does not cover.
- The guard adds one CI job (about 4 minutes) to every pull request.
- Linux WebKit renders WebGL through Mesa, not Metal. It does not reproduce every iOS behaviour,
  but this class of failure (one NaN pixel through the bloom) is device-independent once a source
  exists.
