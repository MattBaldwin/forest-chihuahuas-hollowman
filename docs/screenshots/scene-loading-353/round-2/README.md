# Loading screen, round 2 (#388)

The fixes for the blind review of 9d8b3518 (median 7.25), filmed on a held loading screen. The
load is stalled after the tap, so the screen stays up.

| file                                                              | what                                                                                                                                   |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `upright-waiting-10s.webm`, `sideways-waiting-10s.webm`           | 10 s of waiting only, 60 frames a second                                                                                               |
| `upright-change-real-pace.webm`, `sideways-change-real-pace.webm` | the change to the game at a phone's real pace: the page's animations stepped by hand at 30 frames a second (1204 ms in all, 47 frames) |
| `upright-held-3x.png`, `sideways-held-3x.png`                     | the held screen at the phone's own pixel ratio, 3                                                                                      |

## Waiting, measured (10 s, before → after)

How far each thing's brightness swings, as a share of its mean (`tools/measure.py`):

- lights: 4–10 % → window 12.6 % upright, 12.1 % sideways; lamps 13–26 %; candle glows 12–23 %. Every candle (12) also has a flame that dances in under a second, each out of step.
- mist: 1.5–4 % with no travel → travels one way, about 8 px/s upright and 16 px/s sideways. Two copies of one bank, moved by one copy's width; no lump crosses a copy's edge, so there is no seam.
- stars: 4 → 10 each way up, 12–32 %.
- screen pixels changing by more than 8 levels: 0.2 % → 2.8 % upright, 10.7 % sideways.

Everything still animates opacity and transform only (compositor only). Not done: sway in a branch or the grass. Done compositor-only, that is a masked copy of part of the picture moving over the original, which leaves a double edge at the tips.

## Lights late after the picture arrives?

They don't start late. With the main thread blocked for 2.5 s, the compositor still ran 60 frames a second with the flicker going. With the real load at a 4x CPU slowdown, the old flicker moved a light by only 1.4–2.5 levels in any 200 ms, which reads as still. The new one moves it by 10–14, from 0.6 s after the picture is in.

## Art faults

- 4 and 8, the hollows: no flat black and no warm smudge. The inner wall on the far side from the light catches that light in the bark's own colour, and nothing is lit under the top lip.
- 5, grass on the path: the tufts' feet are set 6 cm into the ground (`still=sunk`).
- 6, the candle's light on its board and the lamp-lit ground: both edges softened (a negative `sharpen`).
- 7, the left lantern: its post turned so the arm holds the lantern clear (`turn=-1.42,-37.2,-0.3`).
- 9, specks in the crown over the hollow trunk: these were stars the grade had placed on dark leaves, so stars are now kept off that crown. The fern edges under the marks are shaded deeper.

## Tools

`tools/hold.cjs DIR BASE SECS` films the held screen. `tools/change-film.cjs DIR BASE` films the change at its real pace. `tools/measure.py DIR` gives the numbers above. All three run against a build with `VITE_DEBUG_HANDLES=true`.
