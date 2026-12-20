# Demo video tool (#132)

Renders the prototype demo video and its vertical cut from the real client build, offline and
frame by frame:

```sh
pnpm install
pnpm demo:video                      # everything: sound, frames, vertical cut, encode
pnpm demo:video --steps=audio        # just the sound mix (recorded library; --sound=synth for the old fallback)
pnpm demo:video --steps=encode       # re-encode from frames already captured
pnpm demo:video --steps=clean,audio,frames,vertical,encode   # from scratch
```

Outputs go to `tools/demo-video/out/` (git-ignored): `hollowman-prototype-demo.mp4`
(1920×1080, 30 fps, H.264 + AAC, at most 60 MB), `hollowman-prototype-demo-vertical.mp4`
(1080×1920, 10 s), `mix.wav`, the individual sounds in `audio/`, and every frame in `frames/`
and `vertical/`. The videos are published as assets of a GitHub pre-release, never committed.

**Requirements:** ffmpeg with libx264 on the `PATH` (`apt-get install ffmpeg`), or set `FFMPEG`
to its path. Playwright's Chromium comes from the root devDependencies. The tool starts the game
server (port 2567) and the client dev server (port 5173) unless they are already running. The
look-dev scene and demo director only exist in dev builds.

## How it works

- **Timeline.** `apps/client/src/lookdev/demo/timeline.ts` holds every shot, camera move,
  player path, overlay, UI step and sound cue, in video seconds. It is pure data, read by both
  the in-page director and this tool. Edit it and re-render.
- **Demo director** (`apps/client/src/lookdev/demo/director.ts`, `/lookdev?demo=1`). It drives
  the look-dev scene (camera, player, flashlight, chihuahua, Hollowman, scare burst, title and
  end cards, speech bubble) on a fixed 1/30 s timestep. The tool calls `__demo.goto(frame)` and
  then screenshots the page. `/lookdev?demo=1&t=31` renders a single still, for framing.
- **Builder and lobby.** These run in the real app, with Playwright's fake clock installed. Each
  frame advances the app's render loop and timers by exactly 1/30 s. Three browser contexts play
  Ana (host), Bo (joins by the share link) and Cy (joins by the code). The UI is captured at a
  1152×648 CSS viewport scaled up to 1920×1080, so it reads at video size.
- **Never real time.** No step records the screen. A slow software renderer (this was rendered
  with SwiftShader in a container without a GPU) only makes the capture take longer. It does not
  drop frames.
- **Resumable.** Look-dev frames already on disk are skipped. Delete `out/` (or pass `clean`) to
  re-render after changing the scene.

## Sound

The sounds come from the game's **recorded sound library** (#138,
[`docs/design/audio-direction.md`](../../docs/design/audio-direction.md)): real CC0 recordings,
processed and committed under `apps/client/public/assets/audio/`. `src/recorded.ts` maps each cue
to a library sound; the ambience, fire and drone are seamless loops that repeat for as long as the
cue needs. `src/mix.ts` builds the ffmpeg graph: each cue is trimmed, faded, set to its level and
delayed to its start. The cues are then summed without normalization and passed through a limiter
at 0.89 (about −1 dBFS). The result is about −23 LUFS integrated, which leaves headroom for the
stinger.

The old synthesized placeholders (`src/sounds.ts`, `src/dsp.ts`) are kept only as an opt-in
fallback, `pnpm demo:video --steps=audio --sound=synth`. They are off by default and must never be
used for anything that ships.

Mix levels (the source of truth is `AUDIO` in the timeline):

| Sound            | Starts | Length |  Level | Fade in / out | Purpose                                     |
| ---------------- | -----: | -----: | -----: | ------------- | ------------------------------------------- |
| Drone            |    0 s |  8.5 s |  −5 dB | 1.5 / 2 s     | Title card                                  |
| Forest ambience  |  7.5 s | 45.5 s |  −3 dB | 2.5 / 0.05 s  | Wind, leaves, crickets, an owl; cut at 53 s |
| Fire (far)       |    9 s |   16 s | −13 dB | 3 / 1 s       | The push toward camp                        |
| Fire (close)     | 24.5 s | 28.5 s |  −4 dB | 0.8 / 6 s     | By the fire, fading toward the treeline     |
| Chihuahua bark   | 29.7 s |  1.2 s |   0 dB | 0 / 0.1 s     | With "STAY IN THE LIGHT."                   |
| Flashlight click |   41 s |  0.4 s |  −5 dB | 0 / 0.05 s    | Flashlight on                               |
| Distant growl    | 49.2 s |  3.6 s |  −2 dB | 0.2 / 0.6 s   | The Hollowman's eyes appear                 |
| Stinger          |   52 s |    3 s |  +5 dB | 0 / 0.8 s     | Riser, then the hit at 52.5 s (the scare)   |
| Drone (bed)      |   55 s |   30 s | −13 dB | 1 / 1.5 s     | Under the builder and lobby                 |
| Drone            |   85 s |    5 s |  −5 dB | 0.5 / 1.5 s   | End card                                    |

The vertical cut takes 44–54 s of the same mix, with a 0.3 s fade in and a 0.4 s fade out.
