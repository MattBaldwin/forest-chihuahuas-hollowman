# Loading screen, round 3 (#388)

The fixes for the blind review of round 2 (median 7.5, lowest 7), filmed on a held loading screen. The load is stalled after the tap, so the screen stays up.

| file                                                              | what                                                                                                       |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `upright-waiting-10s.webm`, `sideways-waiting-10s.webm`           | 10 s of waiting only, 60 frames a second; the window's event falls inside them                             |
| `upright-change-real-pace.webm`, `sideways-change-real-pace.webm` | the change to the game at a phone's real pace: the page's animations stepped by hand at 30 frames a second |
| `upright-held-3x.png`, `sideways-held-3x.png`                     | the held screen at the phone's own pixel ratio, 3                                                          |

## 1. The change: through mist, never both pictures

A dissolve, however eased, has a middle that is half one picture and half the other, and that read as a double exposure. Now no frame holds both:

1. After the hold (the marks seen all lit, 120 ms), the words and marks go (200 ms). The window, lamps and candles go out (300 ms): their glows, pools and flames fade, and the window's unlit patch and a dark spot on each lamp's head come up. The unlit patch is cut from the picture, so the painted-in lit window goes out too, not just its glow.
2. Meanwhile mist rises from the clearing: a bank taller than the screen, its top a ragged soft edge (lumps of the waiting mist scaled up), with light and darker masses in its body. By 650 ms its solid part covers the whole screen.
3. Only then, under it, does the picture go, in one step, unseen.
4. The mist thins and lifts over the game until 1250 ms, nearly evenly: at most about 5 % of the game a frame at 30 frames a second.

1.25 s from the hold in all. Transform and opacity only. The mist's grey-blue lies between the night's brightness and the day's, so the light rises without a jump.

Filmed at its real pace: 1404 ms from the tap to the last frame (the 120 ms hold, the 1250 ms mist, the 34 ms end), 53 frames each way up.

## 2. The wait

- **Clouds** drift one way, slowly, on their own layer: clusters of soft lobes, moonlit on top, two copies travelling one copy's width, as the mist does. A mask of the sky (cut from the picture, the tower taken out) keeps them off every crown and the tower.
- **Mist on the path, upright**: a second, denser bank crosses the path below the candles, nearer and faster than the first.
- **Candles**: calmer, each its own. A slow lean of 1.7 to 3.1 s instead of a dance under a second, each flame its own size (0.8 to 1.15), and a shallow breath on the glow instead of the lamps' deep flicker.
- **The one rare event**: 6.4 s in, the figure in the tower's window steps aside out of the glass, stays about 1.6 s, and comes back. The empty window and the figure are cut from the picture (`tools/patches.py`): together they are the window as it is, so nothing changes until the figure moves, and after the event the picture's own window shows again. Once a load.

Measured over the 10 s (`tools/measure.py`): lights swing 6–23 % upright and 6–26 % sideways (window 15.8 % and 20.1 %); ten stars each way, 17–33 %; screen pixels changing by more than 8 levels: 8.6 % upright (was 2.8 %), 12.2 % sideways (was 10.7 %). The mist band's own number in reads the old band's rows and so misses the new path mist; the films show it.

## 3. The hollow, sideways

Third round, so it is gone: the sideways still is rendered with no hollow in the great trunk (a still-only switch, `still=noholes`, in the look checkout). The trunk's bark is whole, and the grade's hollow fixes for that picture are removed.

## 4. The words, sideways

The shade under the words was an ellipse 230 px wide with a 34 px soft edge, and its edge cut the lamp's gold pool in half. Now it is wide and soft: 300 px, with a 150 px soft edge, deepest under the words' middle, and gone well before the lamp.

## Small ones, upright

- The dark smudge in the cloud left of the cabin (380, 840) is lifted to the colour of the cloud round it.
- The two pale leaf clusters (820, 680 and 890, 240) are shaded into the crown's dark.

The upright still is otherwise as it was.

## Tools

- `tools/patches.py` cuts the window's patches and the sky mask from the graded pictures.
- `tools/hold.cjs DIR BASE SECS` films the held screen.
- `tools/change-film.cjs DIR BASE` films the change at its real pace.
- `tools/measure.py DIR` gives the waiting numbers.

The films run against a build with `VITE_DEBUG_HANDLES=true`.
