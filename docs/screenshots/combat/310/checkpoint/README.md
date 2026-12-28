# Three hardest fights, one of them sideways too (third checkpoint)

Shot 2026-12-28 for the frame-by-frame review of the poses (#310, #369, #372). Phone size (390 x 844 at 2x), 30
frames a second, medium quality, by day in an open spot, real touch controls. Frame numbers count from 0.

**Built from** playable build 2 (`3d2b39c5`: new look, camera of a downed player) merged with #396: film b at `1afe06de`,
film a at `a24dd2d6`, films c (both) at `3b248195`. (After films c the picture's way down for a head was moved to another place in the code, against memory use per frame; it now follows one frame later.) Only films c show the present camera and look of who is in the way; the full set comes next. Conflicts: the HUD files as in the playable build,
`swing-layer.ts` and the imports of `combat-presenter.ts` and `character-view.ts` with both sides. Tuned as the owner
plays it: the Hollowed has 35 health and waits 0.9 s after a blow.

| Film                                   | What it shows                                                    | Look at                                                                                  |
| -------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `a-two-hollowed.mp4`, 210              | two Hollowed, three chains of three, a dodge, one of them dies   | 126-150: the cut arm falls and stays down; 148-209: the dead man                         |
| `b-three-hollowed.mp4`, 240            | three Hollowed, twelve blows, a dodge: one stick, several bodies | 40-56 and 119-147: flashes on several; 147-160: rising; 222-239: the dead man            |
| `c-three-bark-skins.mp4`, 222          | three Bark Skins, a chain between them; the player goes down     | 63-104: the one in front is a faint body, then solid before its blow; 132-221: the fall  |
| `c-three-bark-skins-sideways.mp4`, 222 | the same fight, the phone held sideways                          | 0-80: every head stays in the picture through every wind-up; 27-40: one hides the player |

## The attackers' heads, sideways

![Above: before, the top edge cuts two of three off. Below: now](heads-sideways-before-and-now.jpg)

## Who hides the player: seven looks at the same two moments

![Seven looks, waiting above and striking below](seven-looks.jpg)

Taken with the clock held, only the look changed. 25, 35 and 45 % each with 12 % ("dark") and 45 % ("lit") of their light,
and a faint line while striking; the last has none. **The last one is in the game:** the faintest that is still a body, with
jacket, trousers and hand. The dark ones are shadows; at 45 % it hides the player again; the line adds nothing.

## Doubts

- Film c, 128 to 134: the one in front is solid as its blow lands. It turned solid before it wound up, and it stands beside
  the player, but its arm crosses their legs.
- Sideways the player stands lower and is drawn smaller while a tall one is near, and the health panel can cover the head
  of one at the far left.
- A second attacker behind the player, near the lens, can still lose their head sideways.
- Film a, from 150: an enemy stands on the fallen man. Living ones do not step round the dead yet.
- The stick sweeps through arms, by choice: stopping behind a hanging arm left it far short of whom it hit.
- A flash on somebody right behind the player is now partly hidden by the player, instead of drawn over their back.
- The stick crosses the player's own right thigh for a few frames as the arm comes home.
- Two takes of the same fight differ, sometimes by whole seconds, so frame numbers are for these files only.
- Attackers coming from outside the picture have no mark yet; #384.
- Rattlers are not in these films, and their wind-up is unchanged. At one who walks away, 15 of 42 of their blows left
  more than 2 cm (9.4 at most) when last measured, before this round.
