# Three fights, upright and sideways (fourth checkpoint)

Shot 2026-12-28 for the frame-by-frame review (#310, #369, #372). Phone size (390 x 844 at 2x), 30 frames a second, medium
quality, by day in an open spot, real touch controls. Frame 1 is the first.

**What they are made of:** this branch at `8895ff3a` (with `main` at `b817e507`), joined with the new bodies of #327
(`7c9c1df8`), the camera for tree trunks of #425 (`0769a59d`, off while fighting), the touch screen of #397 (`dfb98705`),
crouching (#366) and playable build 2. Also in the join and not in this branch: the patch for `look-trial/falls.ts` posted
on #427, and a slower turn of the camera when the player goes down (0.6 s, not 0.17). Tuned as the owner plays it: the
Hollowed has 35 health and waits 0.9 s after a blow.

| Film                                   | What it shows                                                | The player is hit at              |
| -------------------------------------- | ------------------------------------------------------------ | --------------------------------- |
| `c-three-bark-skins.mp4`, 222          | three Bark Skins, a chain between them; the player goes down | 12, 35, 77, 99, 156; falls to 190 |
| `c-three-bark-skins-sideways.mp4`, 222 | the same, sideways                                           | 11, 34, 74, 97, 154               |
| `d-three-hollowed.mp4`, 195            | three Hollowed, who can step back; eight blows, a dodge      |                                   |
| `d-three-hollowed-sideways.mp4`, 195   | the same, sideways                                           |                                   |
| `e-two-hollowed.mp4`, 195              | two Hollowed, the same input; one of them dies               |                                   |
| `e-two-hollowed-sideways.mp4`, 195     | the same, sideways                                           |                                   |

## Doubts

- Film c, 18 to 29 and 60 to 71: whoever draws back is cut by the right, then by the left edge, for the first 12 frames of
  the blow. They are in the picture before it lands. Three giants do not fit an upright phone at once.
- Film c, 34 to 65: the one at the right strikes, then stands beside the player under the buttons. It covers the player's right
  side while it strikes.
- Film c, from 180: the stick in the hand of the player lying there points up at 21 degrees; it should lie on the ground.
- Films d and e, around 138: the LIGHT button lies over the face of the one drawing back.
- Film d, 1 to 25: the first attacker is behind the player's own back.
- Film e, from 150: the cut-off arm lies flat (14 cm high) and points away from the camera, so it looks as if it stood.
- Between two quick blows the stick slows down before the second (from 72 degrees a frame to 11). The chest folds and
  unfolds fast in the second blow, up to 22 degrees a frame. Both are in the recorded move.
- An enemy can stand on a fallen one. Living ones do not step round the dead yet.
- The stick sweeps through arms, by choice: stopping behind a hanging arm left it far short of whom it hit.
- Attackers coming from outside the picture have no mark at the body yet; #384.
- Two takes of the same fight differ, sometimes by whole seconds, so frame numbers are for these files only.
- Rattlers are not in these films.
