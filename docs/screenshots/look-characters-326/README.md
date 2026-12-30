# People and creatures of the look trial (#326): what each picture shows

**What shows which head** (30 December 2026), all after the review's list of six:

- `fallen`, `fallen-*`, `waking-*` and `every-picture/fall`: `a73e9fa3`.
- `walk-*`, `run-*`, `sneak-*`, `turn-*`, `light-stand-*`, `light-walk-*` and the rest of `every-picture`: `5a602e27`. The one change to the figures since then, the hands of someone lying on the ground, does nothing while the player is up.
- Everything else (`player-*`, `hollowed-*`, `dog`, `in-play*`, `light-hand`, `stand-*`, `blocked-*`) is from the round before, `875e55b6`; the list changed nothing in it, except that the "down" tiles of `in-play*` show the fallen player as before. (The folder `closest` is older still; its own README says from when.)

The new ones come from playable build 8 (`5191f700`) joined with this branch, on the author's machine only. They were recorded without the forest stack that `main` has since. Of the older ones, the seated one and the one at the bend come from this branch's own build, all others from playable build 7 (`4bdb5b6b`) joined with `875e55b6` and with #451 (`a1cb6a3a`, the blood on the ground). The flashlight is in the left hand and follows #413's rule there. Nothing is retouched. Sheets are only cut together, scaled and labelled.

**What to look at**

- **The hands, from behind** (`light-hand`, and "mouse aim" in `player-day` and `player-night`): the wrist goes on in line with the forearm, and the back of the hand and the knuckles show.
- **The fall** (`fallen-*`, `every-picture/fall`): each leg stays on its own side; lying, both forearms and hands show to the end, the flashlight lit in the hand on the ground.
- **The light off and on** (`light-*`, `every-picture/light` and `light-walking`): one even turn, never back.
- **The soft shadow** under the feet (`walk-*`, `run-*`): it stays under the planted foot.
- **A corner** (`turn-open-*`, `every-picture/corner`): the body takes about 8 pictures, and the passing foot clears the ground.
- **Down into the crouch** (`sneak-*`, `every-picture/sneak`): about 8 pictures, and no trousers through the shirt's tail.
- **Not here any more:** the one behind the trunk by day (taken out of this PR) and the swings (#440's).

- **Settings:** Medium graphics, software Chromium, with the lights a phone gets, by night as well.
- **Placed cameras:** the portraits, the dog and the hand sheets use a camera set by hand and no HUD. The films and both `in-play` sheets are the game's own camera and touch controls.
- **The "8 fps" in some pictures** is the recorder's stepped clock, not the game's speed.
- **The Hollowed in `hollowed-day`, `hollowed-night` and the first moments of `fallen-*`** is placed there by the recording mode, which also puts a test player beside the real one. That test player was left out for these pictures. It is not in the game.
- **The white ring** at the camp fire is the game's mark for what the Use button acts on.

## Pictures

| File                | Left to right, row by row                                                                                                                                                                                                                                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `player-day`        | The player by day. Top, by a camera set by hand: front, side and back from 3 m, behind at the distance of aiming with a mouse (1.8 m), and the face from 1.3 m. Below, the game itself on a phone: upright at rest and looking up, sideways at rest, looking up, and crouched looking up, which is the closest a phone gets. The last tile is cut out of "sideways, at rest" |
| `player-night`      | The same ten by night beside the camp fire                                                                                                                                                                                                                                                                                                                                   |
| `hollowed-day`      | A Hollowed enemy by day. Top: front, side and back from 2.6 m, the face from 1.3 m. Bottom, with the lens of the game: the closest in play, 1.55 m, from the front and from behind, and 2.2 m. No glow in the eyes by day                                                                                                                                                    |
| `hollowed-night`    | The same seven by night in the player's flashlight                                                                                                                                                                                                                                                                                                                           |
| `dog`               | The chihuahua (1.4 times real size, the owner's choice): face, both sides, back. Top row day, bottom row night                                                                                                                                                                                                                                                               |
| `in-play`           | As played, phone held upright: standing, walk, run, sneak, walking at night with the light on, down                                                                                                                                                                                                                                                                          |
| `in-play-sideways`  | The same six moments with the phone held sideways                                                                                                                                                                                                                                                                                                                            |
| `light-hand`        | Rows 1 to 3 the left hand with the flashlight, rows 4 to 6 the right hand with the stick; standing, walking, crouched. Each from close behind, behind at 1.5 m, the outer side, and the front. The stick hand's camera stands a little further out, or the body would cover it                                                                                               |
| `fallen`            | The player down, from the game's own camera, cut out and enlarged: upright and sideways, by day and by night with the light on. The dark red under the legs is #451's blood on the ground                                                                                                                                                                                    |
| `hollowed-standing` | The two in the forest, in this branch's own build. Row 1: the one at the bend by night, from 6, 3.6 and 2 m. Rows 2 and 3: the one in the camp chair by day and by night, from the trail, the same at four times the size, and from the front. Low sun is #411's and not in this build                                                                                       |

## Films (30 frames a second, the game's own camera)

| File                            | Shows                                                                                           |
| ------------------------------- | ----------------------------------------------------------------------------------------------- |
| `walk-*`                        | From standing into a walk                                                                       |
| `run-*`                         | From standing into a run                                                                        |
| `sneak-*`                       | Crouching down and sneaking off                                                                 |
| `turn-*`                        | Walking, a hard turn, stopping at the woodpile                                                  |
| `turn-open-*`                   | A turn on open ground, walking on, stopping                                                     |
| `blocked-*`                     | Walking into the cooler and pressing on: the legs stop at once                                  |
| `fallen-*`                      | Struck down, by day, and lying there                                                            |
| `fallen-night-*`                | The same by night                                                                               |
| `waking-*`                      | The last moments down, the black, and waking at camp: sitting, a look up, standing. Every frame |
| `stand-*`, `stand-night-*`      | Five seconds of standing about, by day and by night                                             |
| `light-stand-*`, `light-walk-*` | At night, the light switched off, then on again, standing and while walking off                 |

(`-*`: `-upright` and `-sideways`. Hollowed enemies come up in the walking films; they are the game's own, by night.)

## Known faults and doubts

- **A strip of stray texture on the Hollowed's left collar** in his lighter copy: from 7 m on Medium, from 2.5 m on Low. It is older than this set; mending seams in the packing did not reach it. The player's change of model can't be seen at 1:1.
- **A smear in the plaid** on the back of the player's left upper sleeve, about 3 cm long. An old fault of the baked texture.
- **The torn edge of the Hollowed's shirt** is a drawn outline of straight pieces when seen at arm's length.
- **Sliding along wood**, pressed against the log or, in `turn-*` from 2.2 to 2.9 s, against the woodpile, the player takes small, low steps. The stick is still pushed until 2.8 s and the body really moves there, so legs that stood still would skate.
- **In `walk-*` the stride is widest at about 2.3 to 2.6 s.** The player walks on at a steady pace there and does not stop.
- **The canvas of the camp chairs stays blue at night** on the side away from the flashlight. It is the forest's surface (#315), not a figure's, and not a change of a few lines here: handed back to that lane.
- **The dark pool that grows under the fallen player's legs** is blood on the ground (`blood-decals`, #451), not a shadow. By day it reads red; by night it is still nearly black.
- **Known, and not worked on in this round:** the waddle of the sneak, the left elbow of the run, the movement of the hips in the walk.
- **The Hollowed's chest is nearly black inside**, on purpose. The back wall with its rows can just be made out.
- **The dog's muzzle and white feet at night** turn grey-blue on the side away from the fire.

## Not in the pictures

- A real phone. None of this was taken on one.
