# HUD round 12, full set (#296, #337, #336): A to H and the checkpoint fixes

- DPR 3 captures on iPhone 13-sized viewports (390x844 upright, 844x390 sideways). The real safe-area insets are drawn as red bands.
- All frames come from the stack top `issue-336-touch-icons`, with `main` merged.
- The backdrop is #322's new-look forest (`?look=trial`), merged locally for these captures only. It is not part of these PRs.
- The sparring ground (`?spar=1`) supplies the downed teen and the foes.
- Every frame was opened and checked one at a time. The `*-crop.png` files are native-resolution crops of the part under review.
- Three kinds of frame are staged, because a real game cannot hold them still:
  - `*-refused-strip`: a copy of the Block button set to "too tired" and pressed, paused at 0, 60, 120 and 200 ms.
  - `*-bothdown-plus2`: two more downed teammates added to the client store, to show "+2".
  - `*-hit92-strip`: a 1-point blow at full health. The sparring duelist's real blows land while the game is still loading, so the card never shows one from 100. The client store is held at 99 health from the staged blow on, as a real blow would leave it.
- Re-shot after the supervisor's review of the final set: `*-foe`, `*-mate-*`, `*-matenight-*`, `*-urgent*`, `*-bothdown*`, the `hit92` strips and their crops.

## A and checkpoint fixes 1 and 2: the downed teammate (`*-mate-*`, `*-matenight-*`)

|                      | Upright                                                                                                                                            | Sideways                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 1 m, on screen       | `up-mate-1m` (crop `up-mate-1m-crop`): the body lies under the stick, so there is no ring there. A thin pink line is drawn round the body instead. | `side-mate-1m` (crop): the same, at the bottom |
| about 8 m, on screen | `up-mate-7m`: the stem and foot, lifted clear of the body                                                                                          | `side-mate-7m`: the same                       |
| off screen           | `up-mate-offscreen`: an edge disc, with its arrow aimed at the body                                                                                | `side-mate-offscreen`: the same                |

- **Fix 1, body floors.** A revivable body never fades below 0.88 (0.7 in the first final set, where the sand showed through shirt and legs). A dead body fades to 0.22. Nothing in `@fch/protocol` marks a body as "being taken", so that case uses the dead floor. The ghost rim draws only below 0.7, so a revivable body has none.
- **The pink line.** About 2 px at 1x, round the outside of the body, with no wash inside it, day and night.
  - It is an inverted hull: back-facing copies of the body's solid parts, pushed out 2 screen pixels and drawn after the body, so only the ring outside the silhouette shows. Cut-out hair cards get no copy.
  - The first version, a pink wash that grew towards the body's edges, is gone. An edge found per pixel was tried in between and came out jagged, with specks at the collar and hair.
  - Checked at full size on hair, straps and layered clothes (the crops).
- **Fix 2, ground ring.**
  - The ring is about 0.55 m across, centred on the chest. It is drawn in the 3D scene, so characters standing in front of it hide it.
  - The ring needs three quarters of itself clear of the touch controls, where a point within 12 px of a control counts as covered. It also needs half of itself clear once the player's own body is counted.
  - When it fails either test, the pink line is drawn round the body instead. Both tests switch back only 0.1 above their limits, so the look does not flicker.
  - In the first final frames, a ring round the stick's base, mostly outside it, still read as a second joystick. That is why the controls test is stricter.
  - `downed-marker-forms.test.ts` checks both looks in both orientations, including a ring hugging the stick.

## B. The pickup tag sideways (`side-longname`, `up-longname`)

The tag's tail reaches the ring in both orientations. It is unchanged since the checkpoint.

## C and checkpoint fix 4: the health card through a hit

- `*-hit-strip`: a real sparring blow of 9 damage. Every second frame is shown.
- `*-hit92-strip`: a 1-point blow at full health (staged, see above). The card is hidden at full health and fades in with the hit. Here the fill runs to the bar's end, which is the hardest case for the badge.
  - The number reads 99 beside "−1" from the card's first visible frame. Before, a staged "−1" sat beside an unchanged 100.
  - The number is now rounded down, never to 0 while alive. Rounded up, a hit leaving 99.6 read 100, and a number that doesn't move after a hit reads as broken. "−N" is what the shown number dropped by, so the two always agree.
  - "−1" starts after the bar's end in every frame.
  - `vitals-layout.spec` checks this on every animation frame, requiring at least 2 px of gap.

## D and checkpoint fix 3: the target look (`*-foe`, crop `up-foe-crop`)

- The ember diamond sits over the target's head whenever that head shows beside or above the player (`up-foe`, `up-urgent`).
- When the player covers the head, there is no world mark. The lit crosshair and Attack are enough (`side-foe`: the foe stands behind the player's legs).
  - "Covers" is judged against the player's drawn shape: a disc round their head and a shoulder-wide column from neck to feet. Their bounds box was as wide as their reach and hid a head plainly beside theirs.
- The ember edge tint on the foe is removed. It read red, drew scan-line noise across the shirt, looked close to the downed pink, and sideways showed only as scraps between the player's legs.
- While the player is down, nothing is marked.
- `foe-mark-place.test.ts` sweeps the target round the player in both orientations.

## E. Block refused while tired (`*-refused-strip`)

- A refused press gets no bright pressed ring. It gives a short dull shake of 260 ms instead.
- With reduced motion, the button dims for a moment instead of shaking.
- The last frame is the button when it can act, for comparison.

## F. Under 30 seconds (`*-urgent`, `*-urgent-night`, crop `up-urgent-crop`)

- The row's time turns strong red and larger, and holds steady.
- The distance stays the dimmest part of the row, but is brighter than before.

## G. When you are down yourself (`*-bothdown`, `*-bothdown-plus2`, crops `*-bothdown-plus2-crop`)

- The list collapses to the most urgent row, with "+2" for the others, and the card tightens.
- The stack ends at 0.348 of the screen height upright (the limit is 0.40) and 0.356 sideways (the limit is 0.45). `downed-card.spec` checks this on every frame.

## H. Small items

- `*-battery` (crop `up-battery-crop`): PICK UP shows an open hand reaching to a short cut of ground. There is no bone. (A first version stood on a slab as wide as Jump's, and the gate's `touch-icons.spec` found the two shared 50.2% of their silhouette at 20 px, against a limit under 50%.)
- `*-sky`: "+0 XP" is never shown, and "+12 XP" is shown.
- **The crosshair in up-sky.** The idle crosshair is at 43% of the height in every upright frame (1089 of 2532 px), and 43.026% here.
  - The old up-sky capture shrank the page's root to 2x2 to show the sky.
  - With no tall viewport, the camera's lens shift went to 0, so the crosshair dropped to the screen's middle (1266 px).
  - The capture is fixed, and the game was not at fault. The same capture had also staged a gain of 0, which is where the "+0 XP" came from.
- The idle crosshair now has a dark outline (2 px, with a softer 3.5 px outer ring), so it holds on pale branches.
- `*-menu-settings`, `*-menu-night-settings`: the scroll arrow is centred, and the list is cut through a row, so a part row shows there is more.
- When you are down and a teammate can reach you, the card leads with "Crawl toward your teammate." in bright text, with the dim line under it. Both frames in G have nobody who can reach you, so this text is covered by `downed.test.tsx`, not by a frame.
