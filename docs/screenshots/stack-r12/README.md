# HUD round 12 checkpoint (#296, #337, #336): A, B, C, D

This is the checkpoint asked for before the full set. Items E to H are not in it yet.

- DPR 3 captures on iPhone 13-sized viewports (390x844 upright, 844x390 sideways). The real safe-area insets are drawn as red bands.
- All frames come from the stack top `issue-336-touch-icons`.
- The backdrop is #322's new-look forest (`?look=trial`), merged locally for these captures only. It is not part of these PRs.
- The sparring ground (`?spar=1`) supplies the downed teen and the foes.
- Every frame was opened and checked before sending.

**A. The downed teammate marker** (`up-mate-*`, `side-mate-*`, `*-offscreen-crop`)

|                      | Upright                                                                                                                          | Sideways                                                                                               |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1 m, on screen       | `up-mate-1m`: a ground ring round the body, the gather ring's shape in downed pink. Its arc is the time left. No disc, no arrow. | `side-mate-1m`: the same. The body lies at the player's feet, so most of the ring runs off the bottom. |
| about 8 m, on screen | `up-mate-7m`: the stem and foot, lifted clear of the body                                                                        | `side-mate-7m`: the same                                                                               |
| off screen           | `up-mate-offscreen`: an edge disc. Its arrow is aimed from where the disc ends up to the body's true direction.                  | `side-mate-offscreen`: the same                                                                        |

- The form switches at 3 m, with a 0.4 m hold so it doesn't flicker.
- On screen now means inside the safe area. A body under the home indicator gets the edge disc, not a sliver of ring.
- A body wholly under a control also gets the edge disc.
- Two teammates are never merged into one disc. They are spread along the edge, at least one disc's width plus a gap apart, and each shows its own time.
- The pulse is kept clear of every button.
- `downed-marker-forms.test.ts` checks every form in both orientations:
  - a sweep of positions at 5, 9, 18 and 40 m, every 6°, where the arrow's line must pass within half a body width of the body;
  - the pulse kept off the controls;
  - two teammates kept apart;
  - a body under a control.

**B. The pickup tag sideways with a long name** (`side-longname`, crop: `side-longname-crop`; upright for comparison: `up-longname-crop`)

- Sideways, the tag used to sit above the ring with its tail stopping short. A beside-the-ring spot is now taken only when the tail reaches the ring, the same rule as upright.
- The same rule changed one more case: with a button above the ring, the tag now goes beside the ring at its level. Before, it went above with a tail 39 px short.

**C. The health card through one hit** (`up-hit-strip`, `side-hit-strip`)

- Every second frame of a real sparring blow (9 damage), from just before "−9" shows until after it is gone. The times are relative to when the page saw "−9".
- The number is always shown. It is never swapped or cross-faded.
- "−9" sits beside the number and fades.
- The end column widens at once when "−9" arrives and eases back only once it has gone. The first strips showed the column easing wider, which drew the badge over the bar's end for a few frames. That is fixed, and `vitals-layout.spec` now checks the first frame.
- Trade-off: while "−N" shows, the bar is about 33 px shorter, rather than always reserving that room. A permanent slot would take the bar below the 55% share the owner asked for in round 10.
- The stamina row folds away with the card, so it never leaves an empty lower half. `vitals-layout.spec` checks that the folded card has equal room above and below: 11 px and 11 px.
- Upright, the player had lost more health in that run, so the bar is in its hatched, low state.

**D. The target look** (`up-foe`, `side-foe`, crops: `*-foe-crop`)

- It shows only when a blow would land: armed, and with a foe the melee assist (#325) has chosen. It is drawn just over that foe's head.
- The idle crosshair stays at the screen's centre.
- The chosen foe was not exposed before. Now `meleeAssistTarget()` returns it, and `meleeAssistYaw` uses the same choice, so the rules did not change.
- Over the hips, a foe straight ahead was hidden by the player, so the mark sat on the player's back. Over the head it always shows.
