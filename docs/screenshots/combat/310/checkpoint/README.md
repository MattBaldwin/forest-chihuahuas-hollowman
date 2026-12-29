# Three fights, upright and sideways (fifth checkpoint)

Shot 2026-12-29 for the frame-by-frame review (#310, #369, #372). Phone size (390 x 844 at 2x), 30 frames a second, medium
quality, by day in an open spot, real touch controls. Frame 1 is the first.

**What they are made of:** this branch at `3c770b42`, with `main` at `b817e507`. Joined with the new bodies of #327 (`7c9c1df8`), the camera for tree trunks of #425 (`0769a59d`, off while fighting), the touch screen of #397
(`dfb98705`), crouching (#366) and playable build 2. Also in the join and not in this branch: the patch for
`look-trial/falls.ts` posted on #427, and a slower turn of the camera when the player goes down (0.6 s, not 0.17). Tuned
as the owner plays it: the Hollowed has 35 health and waits 0.9 s after a blow.

| Film                                   | What it shows                                                | The player is hit at  |
| -------------------------------------- | ------------------------------------------------------------ | --------------------- |
| `c-three-bark-skins.mp4`, 222          | three Bark Skins, a chain between them; the player goes down | 12, 35, 77, 99 (down) |
| `c-three-bark-skins-sideways.mp4`, 222 | the same, sideways                                           | 12, 34, 76, 99 (down) |
| `d-three-hollowed.mp4`, 195            | three Hollowed, who can step back; eight blows, a dodge      | 10, 30, 111, 150      |
| `d-three-hollowed-sideways.mp4`, 195   | the same, sideways                                           | 10, 29, 116, 140, 176 |
| `e-two-hollowed.mp4`, 195              | two Hollowed, the same input; one of them dies               | 10, 38, 109, 184      |
| `e-two-hollowed-sideways.mp4`, 195     | the same, sideways                                           | 13, 39, 111, 186      |

**The recorder changed:** the page's own animations (the card, the bars) ran by the wall clock while the game was stepped
frame by frame, so in the last set the card "You're down" came up while the player still stood. They now go by the film's
time.

## Doubts

- Not changed since the last review: the dodge (no push-off, no weight on landing), and the rear leg, stretched long and
  held after a blow. The leg is in the recorded move; gathering it sooner breaks the limits of `lunge-feet` and
  `lunge-balance`.
- Upright, one of three still stands under LIGHT and JUMP at times (film c about 30 to 90, film d 150 to 190), and LIGHT
  lies over the face of one now and then.
- Film c, upright, 20 to 50: the one at the right is cut by the edge of the picture. Three giants do not fit an upright
  phone.
- Film c, sideways, from 110: a Bark Skin stands over the head of the player lying there, and goes faint while the player
  falls. Living ones do not step round the fallen yet.
- Films d and e, sideways: from behind, the player's back covers the one they strike for some pictures (film d 101 to 146).
- Between two quick blows the stick slows down before the second (from 72 degrees a frame to 11). The chest folds and
  unfolds fast in the second blow, up to 22 degrees a frame. Both are in the recorded move.
- The stick sweeps through arms, by choice: stopping behind a hanging arm left it far short of whom it hit.
- Attackers coming from outside the picture have no mark at the body yet; #384.
- Two takes of the same fight differ, sometimes by whole seconds, so frame numbers are for these files only.
- Rattlers are not in these films.
