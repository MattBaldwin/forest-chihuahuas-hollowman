# Loading screen captures (#353)

What the player sees between tapping **Single Player** and the game, on an iPhone held upright (390×844) and sideways (844×390). Made by `apps/client/scripts/scene-loading-shots.ts` against the end-to-end preview build. The CPU is slowed 4× so the load lasts long enough to see. The frames are real painted frames from Chrome's screencast, so the times are the nearest painted frame, not exact.

## `picture/`: the two stills alone, full size

Rendered from the look lane's issue-315-look-trial at b0f76dc6, with the local still-only switches in `look-checkout.patch` (below).

**Sharpness.** Both stills are drawn at three times the phone's size and averaged down 3×3 before the grade (a box filter: each pixel is the plain mean of the nine it covers).

- Round 1 asked for 2×, but the look's quality presets cap the pixel ratio at 2, so the shot was really drawn at 780×1688. The screenshot enlarged that, which is where the 2–3 px steps on needles and the window's edge came from.
- The shot now lifts the cap (`maxdpr=9`) and keeps the render scale at 1 (`dynres=0`).
- Each shot logs what was drawn into `sizes/`:
  - the drawing buffer is 3510×7596 upright and 7596×3510 sideways;
  - every full-size target (the MSAA renderbuffers, the post textures) is the same size;
  - only the bloom's half- and quarter-size targets are smaller.
- `sizes/` also has the old shot's log (`before-2x-cap.json`: 780×1688).
- `sharpness/` shows the three spots the review named (needles, round crowns, the window's top edge), before and after, at 1:1 enlarged with nearest-neighbour so each pixel shows.

WebP at quality 0.78: 124 KB upright, 141 KB sideways, under the 150 KB limit. The finer picture takes more bytes at the same quality.

- **`landscape.jpg`** (2532×1170, sideways): from the trail at eye height (1.9 m), turned 16° right of the tower, 56° lens.
  - In the foreground: the lamp-lit grass, the whole hollow trunk and the path up to the tower.
  - The tower is whole, with sky above its roof, and the figure is in its lit window.
  - **The moon is moved in this still.** A lens wide enough for all that takes in the moon at the top left, stretched into a pale egg brighter than the window. So the sky's moon is drawn behind the camera here (`moonsky=0,0.3,1`). Only the painted sky changes: the moonlight and the shadows are the game's own.
  - The candles up the path are lit, and stand on their own: the boots beside them read as flat brown blocks from here, so this still leaves them out.
    - Round 3: each has a small pointed flame, warm, with a paler core, instead of the round glow that read as a light bulb.
    - The wax comes in four heights and girths, the candles are spaced unevenly, and each throws a soft warm patch on the path and grass round its foot.
  - Left out (round 3), with nothing in their place but what stood behind them:
    - the cabin at the left, whose stepped gable end reads as a wooden staircase with a door stuck on from this side (reported to the look lane: the game needs it fixed too);
    - the cairn that stood just over the "I" of _Into_.
  - Nothing stands under the words. A heap of scrap and a supply crate there were the game's own pickups, and this still leaves them out. The ferns under the marks are darkened in the grade.
  - The great crown over the hollow trunk is lifted a little in the grade. Any lone pale speck in it (a gap, a leaf turned to the moon) is filled from the leaves round it.
  - Round 3, the crown at the top right: its leaves get the same cool moonlit edge as the crown left of it, and its brown cast is gone. The split limb above the hollow trunk, which stood out as if pasted on, is darkened into the crown from its top, and left as it is at its base.
  - Smaller stars than upright, thinner right of the tower, and none in front of the clouds (see **Stars** below).
  - **The hollow trunk (#388).** The review found its bark streaked, its edge smudged into the sky, and its hole a flat black. In the grade now:
    - the moonlit edge (`moonEdge`) no longer reaches the trunk's own outline, so the sky beside it stays clean (`out`);
    - the bark is sharpened a little (`sharpen`), which takes out the smear;
    - the hole is darker towards its back and gets a faint warm inner wall on the side away from the lantern (`hollow`), so it reads as a hollow, not a hole cut in the picture;
    - the shade over the grass at its foot is lighter (0.45 and 0.3, were 0.85 and 0.5).
    - The right edge of the hole stays a little soft: that comes from the render itself, not the grade.
- **`portrait.jpg`** (1170×2532, upright): up the trail to the tower, 1.6 m right of where it stood in round 1, so that a broadleaf crown no longer hangs on a fir trunk at the top left.
  - The foot of the grade is lighter (0.75, was 0.9), so the grass in the bottom quarter reads.
  - Left out of this still: the row of boots in the grass at the right, which read as three chair seats without legs; the notice board, which stood in front of the hollow trunk; the game's pickups; the flower spikes in line with the figure of sticks; and (round 3) the thin far trunk that stood up behind the figure's head and tangled with it.
  - The same star rules as sideways, at the usual size.
- **The window, both stills:** a frame of its own, with clean corners and one glazing bar, a transom over the figure's head. There are no deck posts across it, so nothing notches its lower left. The figure stays in front of the glass and inside the frame, and the deck rail still crosses it below the shoulders, as before.

## Stars

Round 3 draws every star in the grade. The renderer draws none (`?nostars`), and `apps/client/scripts/loading-picture-stars.ts` places each star only where the sky is clear all round it:

- clear of the frame by its glow and 4 px more;
- every sample of its disc and of a ring round it is night sky, blue over red, as light as this picture's sky at least;
- that sky changes by no more than 7 levels across it. Sky changes by one or two; dark leaves, even blue ones, by tens.

None are drawn in the boxes each picture names: between the tower's braces, in front of the sideways clouds, and in the lower half, where the sky between the trunks is mist.

**Why round 2's test missed the stars the review found.** In round 2 the grade found the renderer's stars and drew each again smaller. A dot it was unsure of, it left alone: one cut by the top edge, or one whose ring touched a brace or a branch. Its test checked exactly that: that the finder skipped lamps and dots at the edge. But those skipped dots were the bad ones, and left alone they stayed at the renderer's full size. So the test passed on the very stars that were wrong.

The new test, `apps/client/tests/loading-picture-stars.test.ts`, checks the result instead. On a sky with braces, a branch, a pale cloud and a trunk at the edge, every star placed is clear of all of them and of the frame by its glow and the margin. It also checks that dark leaves, uneven or flat, get none. The same rule, run on the round-2 picture, refuses all six spots the review named upright:

- (440, 2): at the frame's edge;
- (483, 913) and (575, 1008): non-sky round them (braces);
- (126, 536): non-sky round it (a branch);
- (62, 252) and (160, 445): sky too uneven (branches).

`round3/stars-upright.jpg` shows round 2 and round 3 side by side.

## `round3/`: the review's spots, round 2 and round 3

At 1:1, round 2 on the left:

- `1-cabin.jpg`: the cabin, left out;
- `2-candles.jpg`: the candles;
- `7-top-right.jpg`: the crown at the top right and the split limb;
- `stars-upright.jpg`;
- `sapling-upright.jpg`: the figure of sticks without the trunk behind its head.

## `life/`: the slow life and the melt, as film and at 1:1 (#388, #422)

**`film-upright.mp4`, `film-sideways.mp4`:** the last 10 s from tapping Single Player into the game, at 30 frames a second, ending with the melt.

- Made on the branch merged with #422's `issue-353-loading-timing`, the way they will ship together. The CPU is not slowed and nothing is held: the load took about 14 s on this machine.
- Chrome painted 46 frames a second. Each film frame is the last painted frame at its time, at the screen's CSS size (1×, which is how Chrome's paint stream comes).

**The melt.** The words and marks go first (200 ms, eased in), then the picture dissolves straight into the game over 850 ms, at an even rate. There is no night between them any more. It starts only once the game has drawn two frames on time (each within 120 ms of the last, `MELT_ON_TIME_MS`), so the dissolve is not spent inside the game's first long frames. Measured on the films, frame by frame on the 30 fps grid:

|          | loading mean | game mean | largest change in one frame | lowest frame |
| -------- | ------------ | --------- | --------------------------- | ------------ |
| upright  | 35.8         | 77.9      | 2.4 (0.06 of the step)      | 35.3         |
| sideways | 31.7         | 84.7      | 3.0 (0.06 of the step)      | 31.2         |

The lowest frame is the loading screen itself, as the words leave: nothing darker comes between it and the game. On this machine the game's first frames come slowly, so each counts as at most a twentieth of the dissolve (see `fades/`) and the melt took about 2.3 s; on a phone drawing 30 frames a second or more it takes its 1050 ms.

**`strip-upright.png`, `strip-sideways.png`:** the whole screen, 1:1 in device pixels (3×), 12 frames over 3 s (one every 250 ms, taken within 2 ms of their times), life on above and off below.

- For these the load was held: the game's code was never sent, so the screenshots, which wait for the main thread, came on time. The life runs on the compositor, so a held load and a running one look the same.

**What moves**, measured over 14 s at 200 ms, 844×390 and 390×844, as how far each light's own spot swings from its mean:

- **Lights:** the tower's window 7 % (both ways up), the lamps and the lantern 7–9 %, the candles along the path 4–10 %. Each light keeps its own beat: the median correlation between two lights is 0.17 upright and 0.04 sideways.
- **Pools of light** on the ground under the near lamps: 6–9 %.
- **Stars:** four each way up, twinkling 21–40 % at their own pace.
- **Mist:** upright, two banks drift across the low ground at twice their old reach. Sideways, a band of mist lies across the tree line, through the tower's legs and the lantern, and drifts sideways; it fades out softly at its top and bottom, and stays clear of the words.
- **No pumping:** the whole picture's mean stays within 0.12 of a grey level upright and 0.4 sideways.
- Everything that moves is a transform or an opacity, so the compositor runs it alone. With reduced motion it all holds still. `tests/scene-loading-life.test.ts` checks both.

**Fixed earlier, still holds:** at 375×667 the life's frame runs 72 px past the top and bottom. The picture clips it (`overflow: hidden`), so the top row of pixels is the same with the life on and off.

## `fades/`: the way in and out, as film

`landscape.mp4`, `portrait.mp4`: every frame painted from the tap to the game alone, made at the phone's own pace (CPU not slowed) on #388 merged with #422, 60 frames a second, each painted frame held as long as it was on the screen. Made with `FILM=1 SLOWDOWN=1` (see below). `brightness.txt` gives each frame's mean brightness, and the melt as a table.

- In: the menu's words go (90 ms), the night comes up with the words (100 ms), then the picture (240 ms, at an even rate).
- Out (#388 review): the words and marks go (200 ms), then the picture dissolves straight into the game (850 ms, at an even rate). No night comes between them.
- No frame shows the picture and the menu at once.
- **The melt as painted here:** the largest change in one frame is 0.053 of the whole step upright and 0.059 sideways, and no frame is darker than the loading screen. This software renderer drew the game's first frames at about 7 a second and painted only every other one, so each frame counts as at most a twentieth of the dissolve (42 ms, `frameCapMs` in #422's `useMelt`). That cap is what keeps each painted step this small: with a twelfth, a step came out at 0.105. Here the melt took 2.4 s; on a phone drawing 30 or more frames a second the cap never binds and it takes its 1050 ms.

**Round 3: the picture seemed to pop in.** The round-2 film showed two nearly black frames, then a nearly full one. Two causes, and neither was the picture's decode or upload:

- **The films themselves.** The screencast sometimes sends a frame after a later one, and the film list kept the order they came in, so it stepped back. ffmpeg's concat list also rounds each picture's duration to 1/25 s, so the film held and skipped frames the screen never did. That is also where the hold and the empty dark frame on the way out (frames 231–233) came from: painted, that fall was even. `scene-loading-shots.ts` now sorts the frames by when they were painted and writes them 60 a second, each repeated for as long as it was up.
- **The fade started too early.** A probe of the picture's opacity each frame showed it began 80 ms before the night under it had begun to come up: its wait was counted from when the screen was made, not from when it was shown, 300 ms later. So the picture came in over the menu's backdrop, and that mix made the uneven rise. Now it waits for the night's own melt-in to end (or a timer, if the browser runs no animations).

The picture now also waits until it is decoded (`img.decode()`) and has been painted once, all but invisible (opacity 0.004), so neither can land inside the fade. In the probe the fade starts one frame after the night is opaque and rises an even 0.069 opacity a frame.

Largest step of the whole rise in one film frame: 9% sideways and 11% upright (16% and 11% over 1/30 s). The way out falls by at most 19% of its fall in a frame, and rises by at most 15% of its rise.

The round-1 films showed four marks, and they are replaced. The crossfade variant B, which was not chosen, is removed rather than re-made.

**The mark being waited for pulses.**

- A soft ember glow over it goes between 50% and 95% lit every 1.4 s (round 3: it used to fall to 0, near the unlit grey, and seemed to switch off). Only its opacity animates, so the compositor runs it alone, and with reduced motion it holds still at 70%. `tests/scene-loading-pulse.test.ts` holds the low at 45% or more.
- It keeps moving through the game's first frame: in software rendering that is one 2.0–2.4 s task in which the page draws nothing. The films show it pulsing there, and the screen no longer looks stuck.
- Cost, at 4× CPU, two runs each, tap to loading screen gone:
  - pulse: 11.6 / 11.9 s and 11.6 / 11.4 s;
  - no pulse: 11.3 / 11.6 s and 10.6 / 11.2 s (upright / sideways).
  - Within the run-to-run spread (about 0.7 s). The compositor does paint every frame while it runs (about 620 frames per load against 80), which is GPU work, not main-thread work.
- `scene-loading-shots.ts` finds the first game frame by the page's own frames (the first after a long one, once the melt is set), no longer by the first frame painted after the HUD mounts. With the pulse, the compositor keeps sending frames of the old loading screen during the long task, and those had been taken for the game.

The menu stays unchanged up to about 400 ms after the tap, upright and sideways alike. That is `SCENE_LOADING_DELAY_MS` (300 ms) plus the menu's own 90 ms fade: a change quicker than that shows no loading screen at all.

## `marks/`: each mark as first painted

The first frame painted after each step's mark, sideways and upright, at 4× CPU, on #388 merged with #422. Times from the tap, sideways (upright):

- `worldgen` +3.4 s (+3.9 s), painted within 4 ms;
- `scenery` +6.2 s (+7.0 s), painted within 12 ms;
- `loaded` +9.4 s (+10.3 s), painted within 10 ms.

The marks are then held lit until the game's first frame is done.

There used to be four marks. The third, `assets`, fired about 0.35 s before `loaded`, but the browser painted nothing between them, so it only ever lit together with the last one (at 1× as well). Waiting for a paint there costs 100–380 ms, so it was dropped: three marks, each seen lit before the next. After `worldgen` and `scenery` the load waits for two animation frames (at most 60 ms each), so that their marks are painted.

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

`apps/client/scripts/loading-picture.ts <look checkout>` renders both stills through the look trial's `scripts/look-trial/shot.ts`, then grades them into `apps/client/src/ui/screens/scene-loading/forest-*.webp`. A 3× still takes about ten minutes to draw in software.

- `NORENDER=1` re-grades without rendering.
- `ONLY=portrait` (or `landscape`) renders one still and keeps the other's raw picture.

The look checkout needs local edits, all in `look-checkout.patch` here (apply it to b0f76dc6). Everything in the scene is still-only: it changes nothing unless a query asks.

- `shot.ts`:
  - `SETTLE`: how long the shot waits after moving the camera. The script passes 9000; with the default 700 ms, a shot sometimes caught the frame from before the camera moved.
  - `SIZES=1` logs the drawing buffer and every texture and renderbuffer allocated.
  - `PICK` names what is at given points of the picture (a ray from the posed camera). That's how the props under the words were found.
  - A longer screenshot timeout, as a 3× still reads back slowly.
- `?maxdpr=`: the renderer's pixel-ratio cap, lifted.
- `?moonsky=x,y,z`: where the sky draws its moon.
- `?still=`:
  - `window`: the lit window's frame and transom, and no deck posts across it;
  - `candles`: candles and glows without the boots;
  - `nogame`: the game's pickups hidden.
- `?drop=x,z;…`: what people left within 1.5 m of those points is left out.
- `?clear=cx,cz,tx,tz,deg`: no flower spike in line with (tx, tz) as seen from (cx, cz).
- `?cut=x,z,r[,verts];…`: whatever the look scatters within r of (x, z) is left out, only shapes with that many vertices if given (round 3: the cabin, the cairn, the trunk behind the figure).
- `?nostars`: the sky draws no stars; the grade places them.
- `?still=candles` (round 3): candles of four sizes, spaced unevenly, each with a pointed flame, a paler core and a warm patch at its foot, facing the sideways still's camera.
- `PICK` also names each hit's geometry and material and its vertex count, which is what `cut` matches on.
