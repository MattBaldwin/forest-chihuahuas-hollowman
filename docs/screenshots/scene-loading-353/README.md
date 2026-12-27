# Loading screen captures (#353)

What the player sees between tapping **Single Player** and the game, on an iPhone held upright (390×844) and sideways (844×390). Made by `apps/client/scripts/scene-loading-shots.ts` against the end-to-end preview build. The CPU is slowed 4× so the load lasts long enough to see. The frames are real painted frames from Chrome's screencast, so the times are the nearest painted frame, not exact.

## `picture/`: the two stills alone, full size

Rendered from the look lane's issue-315-look-trial at b0f76dc6 (lamp posts drawn as far as their light, a window figure with head, neck and shoulders). Both are rendered at twice the phone's size (pixel ratio 6) and averaged down 2×2 before the grade, so needle edges and the window's edge have no stair steps. That costs the game nothing: it loads a picture of the same size. WebP at quality 0.86 (upright, 136 KB) and 0.82 (sideways, 125 KB), under the 150 KB limit.

- **`landscape.jpg`** (2532×1170, sideways): from the trail at eye height (1.9 m), turned 16° right of the tower, 56° lens.
  - In the foreground: the lamp-lit grass, the whole hollow trunk and the path up to the tower.
  - The tower is whole, with sky above its roof, and the figure is in its lit window.
  - **The moon is moved in this still.** A lens wide enough for all that takes in the moon at the top left, stretched into a pale egg brighter than the window. So the sky's moon is drawn behind the camera here (`moonsky=0,0.3,1`). Only the painted sky changes: the moonlight and the shadows are the game's own.
  - The great crown over the hollow trunk is lifted a little in the grade. Any lone pale speck in it (a gap, a leaf turned to the moon) is filled from the leaves round it.
- **`portrait.jpg`** (1170×2532, upright): up the trail to the tower, 1.6 m right of where it stood before, so that a broadleaf crown no longer hangs on a fir trunk at the top left. The foot of the grade is lighter (0.75, was 0.9), so the grass in the bottom quarter reads.

## `fades/`: the two ways in and out, as film

Painted frames at the phone's own pace (CPU not slowed), each held as long as it was on the screen. Made with `FILM=1 SLOWDOWN=1` (see below).

- **`A-short-dip-*.mp4`, the one in the code.**
  - In: the menu's words go (90 ms), the night comes up with the words (100 ms), then the picture (120 ms). The dark between is about 70 ms.
  - Out: the words go (80 ms), the picture goes to the night (80 ms), then the night to the game (110 ms).
  - No frame shows the picture and the game at once.
- **`B-faster-middle-*.mp4`**, for comparison.
  - In: the picture comes up together with the night (a crossfade from the menu).
  - Out: a 70 ms crossfade, which still shows one frame of the picture over the game.

Both films were made before the marks went from four to three.

The menu stays unchanged up to about 400 ms after the tap, upright and sideways alike. That is `SCENE_LOADING_DELAY_MS` (300 ms) plus the menu's own 90 ms fade: a change quicker than that shows no loading screen at all.

## `marks/`: each mark as first painted

The first frame painted after each step's mark, sideways and upright, at 4× CPU. Times from the tap: `worldgen` +2.6 s, painted about 0.2 s later; `scenery` +4.0 s, painted 20 ms later; `loaded` lights as the game comes up, and all three are then held 120 ms before the words go.

There used to be four marks. The third, `assets`, fired about 0.35 s before `loaded`, but the browser painted nothing between them, so it only ever lit together with the last one (at 1× as well). Waiting for a paint there costs 100–380 ms, so it was dropped: three marks, each seen lit before the next. After `worldgen` and `scenery` the load now waits for two animation frames (at most 60 ms each) so that their marks are painted.

## `after/`: tap to game, as painted

For each of `landscape-` and `portrait-`:

- `01-tap-0ms` … `05-tap-500ms`: the menu as it is tapped. Its words and buttons fade first while its backdrop stays, then the plain night with _Into the forest…_ comes over it.
- `06-tap-1500ms`: the forest picture is in under the words, with the three progress marks.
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

The look checkout needs two small local edits, in `look-checkout.patch` here (apply it to b0f76dc6):

- `shot.ts` reads `SETTLE`, how long the shot waits after moving the camera. The script passes 9000: with its own 700 ms wait, a shot sometimes caught the frame from before the camera moved.
- The look trial's sky reads `?moonsky=x,y,z`, where the sideways still draws its moon.
