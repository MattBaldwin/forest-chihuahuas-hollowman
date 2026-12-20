# ADR 0030: A software renderer starts on Low

- Status: accepted (agent's choice, within the quality-presets scope of #27)
- Issue: #178
- Related: ADR 0016 (quality presets), #157 / #161 (`isSoftwareRenderer`, the shader warm-up skip)

## Context

A browser with no GPU acceleration (SwiftShader, llvmpipe or softpipe: a headless browser, or a
machine whose GPU the browser blocklists) rasterizes WebGL on the CPU. It started on Medium and ran
at about 4 fps. The preset was picked before the renderer existed, so the game could not know.

## Decision

1. **One detection.** The renderer check is the existing `isSoftwareRenderer` (the shader warm-up
   skip). Boot creates the `Renderer` first, asks it, then applies the chosen preset. Every preset
   creates the canvas the same way (`antialias: false`), so nothing about the context depends on
   the preset.
2. **A pure resolver, `startupQuality`** (`engine/quality.ts`), decides the starting preset, in
   order: an explicit `?quality=`; the player's saved choice; Low on a software renderer; the
   default (Medium). Pages opened to measure (`?bench`, `?stats=1`) skip the renderer check, so
   their numbers stay comparable between machines; the benchmark always names its preset anyway.
3. **"Saved preference" means picked by the player.** Settings are saved whole whenever anything
   changes, so a stored `quality` alone does not show a choice. `Settings` gains `qualityChosen`,
   set when the player picks a preset in **Settings → Graphics quality**. Until then the stored
   quality is only what this machine last started on, and is decided again at every launch (a
   browser whose GPU comes back starts on Medium again). Settings saved before the flag existed
   count as chosen only when they hold a level other than the default, because the default was
   written whether or not the player picked it.
4. **The notice.** While the software default is in effect, the main menu shows one line, "No GPU
   acceleration on this device, so graphics start on Low.", with a **Graphics settings** link
   that opens settings with focus on the quality picker, and a close button. It is a polite
   `role="status"` region, not an alert: nothing is wrong, and it must not interrupt a screen
   reader. Closing it is saved (`softwareNoticeDismissed`); picking a preset also hides it.

## Consequences

- The end-to-end suite, which renders on SwiftShader, now plays on Low unless a spec asks for a
  preset with `?quality=`. That is what a player on such a machine gets.
- A player who explicitly chose Medium before this change, on a software renderer, starts on Low
  once; picking Medium again in settings keeps it from then on.
