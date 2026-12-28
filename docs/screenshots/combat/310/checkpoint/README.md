# Three hardest fights, one of them sideways too (third checkpoint)

Shot 2026-12-28 for the frame-by-frame review of the poses (#310, #369, #372). Phone size (390 x 844 at 2x), 30
frames a second, medium quality, by day in an open spot, real touch controls. Frame numbers count from 0.

**Built from** playable build 2 (`3d2b39c5`: new look, camera of a downed player) merged with #396: film b at `1afe06de`,
films a and c (both) at `a24dd2d6`, with the new fade. Conflicts: the HUD files as in the playable build,
`swing-layer.ts` and the imports of `combat-presenter.ts` and `character-view.ts` with both sides. Tuned as the owner
plays it: the Hollowed has 35 health and waits 0.9 s after a blow.

| Film                                  | What it shows                                                    | Look at                                                                       |
| ------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `a-two-hollowed.mp4`, 210             | two Hollowed, three chains of three, a dodge, one of them dies   | 126-150: the cut arm falls and stays down; 148-209: the dead man              |
| `b-three-hollowed.mp4`, 240           | three Hollowed, twelve blows, a dodge: one stick, several bodies | 40-56 and 119-147: flashes on several; 147-160: rising; 222-239: the dead man |
| `c-three-bark-skins.mp4`, 222         | three Bark Skins, a chain between them; the player goes down     | 62-127: the one in front goes and comes back; 132-221: the fall               |
| `c-three-bark-skins-sideways.mp4`,222 | the same fight, the phone held sideways                          | 0-62 and 82-131: close, but hiding nothing: solid; 63-81: head over head      |

## Who hides the player: waiting, and striking

![Left, frame 98 of film c: it waits, a dim shape. Right, frame 114: it strikes, with a thin outline](waits-and-strikes.jpg)

Left it waits, right it strikes. The outline runs round the whole body. One on the striking arm alone was not tried: the
body is one mesh, so it would take another shader program, and Low has none left.

## Doubts

- **Film c, 63 to 121: the Bark Skin in front is as good as gone for two seconds.** The fight behind it is plain to see.
  While it waits (81 to 104) only its dark shadow on the ground says that it is there.
- The same film, 126 to 143: solid again, it hides up to half of the player for some frames before it goes again.
- The same film, from 163: it stands over the head of the player who lies there and stays solid.
- Sideways, 63: an enemy goes in the middle of its blow, because its head passes over the player's.
- Film a, from 150: an enemy stands on the fallen man. Living ones do not step round the dead yet.
- The stick sweeps through arms, by choice: stopping behind a hanging arm left it far short of whom it hit.
- A flash on somebody right behind the player is now partly hidden by the player, instead of drawn over their back.
- The stick crosses the player's own right thigh for a few frames as the arm comes home.
- Two takes of the same fight differ, sometimes by whole seconds, so frame numbers are for these files only.
- Attackers coming from outside the picture have no mark yet; #384.
- Rattlers are not in these films, and their wind-up is unchanged. At one who walks away, 15 of 42 of their blows left
  more than 2 cm (9.4 at most) when last measured, before this round.
