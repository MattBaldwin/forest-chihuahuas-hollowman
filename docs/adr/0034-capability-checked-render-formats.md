# ADR 0033: Render formats are capability-checked; the grade LUT is half float

- Status: accepted
- Issue: #191
- Related: ADR 0016 (atmosphere and quality presets), ADR 0029 (context loss during load)

## Context

On the owner's iPhone (iOS Safari) the game reached the HUD, but the 3D scene was black. CI
never saw it: its Chromium renders with SwiftShader, whose WebGL2 has every extension the game
uses.

The night post stack (`PostPipeline`) grades the image through a 3D LUT (`postprocessing`'s
`LUT3DEffect`, blend `SRC`). `postprocessing`'s `LookupTexture` stores the LUT as 32-bit floats
(RGBA32F) with linear filtering. Linear filtering of a 32-bit float texture needs
`OES_texture_float_linear`, which iOS Safari's WebGL2 (ANGLE on Metal) does not expose. Without
it the texture is _incomplete_, every sample reads (0, 0, 0, 1), and the `SRC` blend replaced the
whole graded image with black. three.js only logs "Unable to use linear filtering with floating
point textures". The menu, lobby and builder draw through `AntialiasedPath`, which has no LUT, so
only the game (and look-dev) went black.

## Decision

1. **The grade LUT is half float (RGBA16F) on every device** (`LUT_TEXEL_TYPE`,
   `bakeLutHalf`). RGBA16F is filterable in core WebGL2, so no capability check is needed and
   every device, CI included, runs the same path. A half holds a grade value to within 1/1024,
   finer than the 8-bit canvas shows. The grade is baked once per change, not per frame.
2. **Every render-target format is chosen from the context's capabilities**
   (`engine/gl-caps.ts`). The post stacks' targets stay half float (no banding, visual quality
   bar item 6) where `EXT_color_buffer_float` or `EXT_color_buffer_half_float` makes RGBA16F
   renderable, and fall back to RGBA8 otherwise, instead of drawing into an incomplete target.
   MSAA samples are capped at `MAX_SAMPLES`. A new format choice goes through `gl-caps.ts`, with
   a fallback valid on any WebGL2 context, and gets a row in its capability-matrix test.
3. **`?debug=gl`** mounts a diagnostics overlay (lazy-loaded; nothing changes without it): GPU and
   driver strings, the extensions that decide formats, the preset and the chosen formats, GL and
   shader error counts, console warnings and errors, and the average colour of the canvas. With
   it, `nopost`, `nolut`, `noshadows` and `nofog` turn one part of the frame off each, and
   `floatlut` restores the old 32-bit LUT to confirm the cause on a device.
4. **Regression check:** the Pages smoke test (`pnpm e2e:pages`) runs single player at a phone
   viewport with Chromium following iOS's filtering rules (`tests/e2e/support/ios-webgl.ts`
   hides `OES_texture_float_linear` and makes linear-filtered 32-bit float textures incomplete,
   as iOS does). It asserts the canvas is not black, and that `floatlut` is, so the emulation
   is shown to catch the bug.

## Consequences

- The game renders on iOS Safari. Desktop output is unchanged to within half-float precision.
- The Pages workflow also runs real WebKit (`pnpm e2e:webkit`) at a phone viewport and checks
  the game scene is not black. Linux WebKit renders WebGL through its own GL backend, not Metal,
  so it complements the iOS-rules emulation; the build agents' sandbox cannot download WebKit, so
  that job runs only on GitHub's runners.
- A unit test builds the post stack on a stub context with no float extensions at all and walks
  every texture and render target it creates: each must be renderable and filterable there.
- `postprocessing` defaults (`LookupTexture`, `frameBufferType`) are not used directly for
  formats any more; they go through `gl-caps.ts`.
