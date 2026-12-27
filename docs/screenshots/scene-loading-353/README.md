# Loading screen captures (#353)

What the player sees between tapping **Single Player** and the game, on an iPhone held upright (390×844) and sideways (844×390). Made by `apps/client/scripts/scene-loading-shots.ts` against the end-to-end preview build. The CPU is slowed 4× so the load lasts long enough to see. The frames are real painted frames from Chrome's screencast, so the times are the nearest painted frame, not exact.

## `picture/`: the two stills alone, full size

- **`landscape.jpg`** (2532×1170, sideways): up the trail to the fire tower, from 5 m up, 3 m back from the trail's edge and turned 10° right of the tower.
  - The tower is whole, nearly upright, with air above its roof.
  - The figure in the lit window shows as head and shoulders over the rail.
  - The moon is out of the frame. A wide lens stretches it into a pale egg brighter than the window.
  - On the right: a lit lamp, the hollow trunk, and a tent by it.
  - The foot of the grade is lighter (0.45), so the path up to the tower reads under the words.
- **`portrait.jpg`** (1170×2532, upright): unchanged. Up the trail to the tower from the trail's own edge; crowns close the top and grass the foot.

## `after/`: tap to game, as painted

For each of `landscape-` and `portrait-`:

- `01-tap-0ms` … `05-tap-500ms`: the menu as it is tapped. Its words and buttons fade first while its backdrop stays, then the plain night with _Into the forest…_ comes over it.
- `06-tap-1500ms`: the forest picture is in under the words, with the progress marks.
- `06b-loading-3x`: the steady loading screen at the phone's own 3×, to judge the picture, banding and type.
- `07-last-loading`: the last loading frame, every mark lit.
- `08-first-game`: the first frame where the game can show through.
- `09a/09b/09c-melting`: the picture melting into the game.
- `10-game`: the game alone, with the HUD.
- `*-sheet.jpg`: all twelve frames in order.
- `*-melt-sheet.jpg`: `07` to `10`, the melt, in a row.
- `landscape-phone-crops.jpg`: the sideways loading screen on three phones, at 2×. The picture is drawn `center / cover`, so each phone sees a different part of it. The iPhone safe areas are shaded red: Playwright can't emulate them, so they are drawn on.
  - 844×390 (iPhone 12–14, 47 px each side, 21 px home bar)
  - 932×430 (Pro Max, 59 px)
  - 667×375 (iPhone SE, none)

  The tower, its window, the words and the marks stay well inside the safe area on all three. On the narrow SE the sides are cut by about 9%, and the tent is a dark sliver at the right edge.

## `before/`: the same frames before #353

The blank screen of a few seconds that #353 fixes.

## `sideways-options/`, `sideways-moon/`: how the sideways picture was chosen

`sideways-moon/README.md` describes the three moonless framings. Number 1, turned right, was chosen; it was then refined into the picture above.

## Re-rendering the stills

`apps/client/scripts/loading-picture.ts <look checkout>` renders both stills through the look trial's `scripts/look-trial/shot.ts`, then grades them into `apps/client/src/ui/screens/scene-loading/forest-*.webp`. `NORENDER=1` re-grades without rendering.

It passes `SETTLE=9000`: how long the shot waits after moving the camera before taking it. The look checkout's `shot.ts` needs to read it (`page.waitForTimeout(Number(process.env.SETTLE ?? 700))`): with its own 700 ms wait, a shot sometimes caught the frame from before the camera moved.
