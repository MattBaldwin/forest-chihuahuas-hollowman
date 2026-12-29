# Three fights, upright and sideways (sixth checkpoint)

Shot 2026-12-29 for the frame-by-frame review (#310, #369, #372). Phone size (390 x 844 at 2x), 30 frames a second, medium
quality, by day in an open spot, real touch controls. Frame 1 is the first.

**What they are made of:** this branch at `57bb790d`, with `main` at `b817e507`. Joined with the new bodies of #327
(`7c9c1df8`), the camera for tree trunks of #425 (`0769a59d`, off while fighting), the touch screen of #397 (`dfb98705`),
crouching (#366) and playable build 2.

Also in the join and not in this branch:

- the patch for `look-trial/falls.ts` posted on #427;
- the camera going down to a fallen player in 0.6 s (`DOWN_EASE_S`, was 0.17), and looking down more steeply there
  (`DOWNED_MAX_PITCH` -0.7, was -0.3), so that a giant standing at their head hides nothing and stays solid. Both belong to
  the HUD lane and are proposals. The steeper view is in both takes of film c; nobody goes down in films d and e;
- the owner's tuning: the Hollowed has 35 health and waits 0.9 s after a blow.

The time on the card "You're down" is the real one for a player alone, 8 seconds.

| Film                                   | What it shows                                                | The player is hit at       |
| -------------------------------------- | ------------------------------------------------------------ | -------------------------- |
| `c-three-bark-skins.mp4`, 222          | three Bark Skins, a chain between them; the player goes down | 13, 36, 75, 97, 154 (down) |
| `c-three-bark-skins-sideways.mp4`, 222 | the same, sideways                                           | 13, 35, 77, 131 (down)     |
| `d-three-hollowed.mp4`, 195            | three Hollowed, who can step back; eight blows, a dodge      | 11, 30, 111, 171           |
| `d-three-hollowed-sideways.mp4`, 195   | the same, sideways                                           | 9, 28, 153, 172            |
| `e-two-hollowed.mp4`, 195              | two Hollowed, the same input; one of them dies               | 11, 39, 111, 161           |
| `e-two-hollowed-sideways.mp4`, 195     | the same, sideways                                           | 11, 39, 110                |

## Doubts

- **Film d, sideways, about 34 to 64 and 100 to 130:** with three close in, the player's back still covers the one they
  strike for some pictures. A higher camera made it less, not gone.
- **Upright, after the dodge** (film d 84 to 92, film e 82 to 89) the view turns by up to 3.8 degrees a picture, about 37
  pixels. It eases in and out, once. Slower, the target leaves the screen. Everywhere else in a fight it is at most 10
  pixels upright.
- As the player goes down the view tips by up to 6.5 degrees a picture, eased: it has further to go than before.
- The stance after a blow is shorter, and the back foot comes in after it, but film e, sideways, 112 to 142, still shows a
  long back leg.
- Upright, one of three giants still stands under LIGHT, JUMP and BLOCK (film c, 60 to 152), and the one at the left is cut
  by the edge of the picture (28 to 65). Three giants do not fit an upright phone.
- Film c, sideways, 46 to 64: the giant at the left stands behind the stick and the health bar.
- A Bark Skin stands over the head of the fallen player. Watched, it may not move.
- The dodge is as it was: no push-off, no weight on landing.
- Between two quick blows the stick slows down before the second. That is in the recorded move.
- The stick sweeps through arms, by choice: stopping behind a hanging arm left it far short of whom it hit.
- Attackers coming from outside the picture have no mark at the body yet; #384.
- Two takes of the same fight differ, sometimes by whole seconds, so frame numbers are for these files only.
- Rattlers are not in these films.
