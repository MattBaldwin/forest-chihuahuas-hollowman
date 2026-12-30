# Loading screen, round 4 (#388): the supervisor's two faults in round 3

The same six files as round 3, made again with round 3's tools (`../round-3/tools`) on a build with `VITE_DEBUG_HANDLES=true`. The held stills now have their own tool (`held-still.cjs`), and the mist's edges have a check (`row-steps.py`).

| file                                                              | what                                                                                          |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `upright-waiting-10s.webm`, `sideways-waiting-10s.webm`           | 10 s of waiting only, 60 frames a second; the window's figure steps aside 3.7–6.1 s into each |
| `upright-change-real-pace.webm`, `sideways-change-real-pace.webm` | the change to the game at its real pace, the page's animations stepped at 30 frames a second  |
| `upright-held-3x.png`, `sideways-held-3x.png`                     | the held screen at the phone's own pixel ratio, 3                                             |

## 1. Dark smudges in the upright sky

Two round dark blobs in the starry sky, and a dark patch under the cabin still faintly there.

The cause: round 3 graded the upright picture from its 9× raw render with `SUPERSAMPLE=2`, so it came out 1755 px wide instead of 1170. Every place the grade gives in the picture's own pixels (the retouches, the hollow, the softened edges) was measured on the 1170-wide picture, so each landed at two thirds of its true position. The two shades meant for pale leaf clusters darkened empty sky, and the lift meant for the cabin's smudge missed it.

The fix:

- The grade now reads the raw picture's pixel ratio from the sizes logged beside it, so it averages down to the phone's size whatever `SUPERSAMPLE` says.
- The upright picture is back to 1170 × 2532.
- The cabin's lift now covers the whole dark lobe.
- The window patches and the sky mask are cut again from the corrected picture.
- The sideways picture comes out pixel for pixel as before.

## 2. The mist's lower edge, ruler-straight as it lifts

The bank was 170 % of the screen tall and ended lifted by 48 % of its own height, so its flat foot crossed the screen at 88 % of the height while the mist was still half there. Its body now runs on below it for half its height again, in the colour its gradient ends in. Its foot stays below the screen until the bank has faded.

The check (`row-steps.py`): for every frame of the change, each row's step to the next row, taken as the median across the width. A straight edge steps every pixel of a row alike, so its median is large. A ragged edge steps only some, so its median stays small. The largest step in any frame:

| film     | round 3                                    | round 4                                        |
| -------- | ------------------------------------------ | ---------------------------------------------- |
| upright  | 15, at 967 ms, row 1679 of 1688 (the foot) | 3, the game's HUD edge (row 618) once it is in |
| sideways | 8, at 1000 ms, row 761 of 780 (the foot)   | 1                                              |

Elsewhere in the change, the ragged top included, steps stay at 1–3 in both rounds.
